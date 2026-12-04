import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  MembershipStatus,
  OrgRole,
  OrgStatus,
  Permission,
  PlatformRole,
  UserStatus,
} from '../constants/roles';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../errors/AppError';
import { OrganizationModel } from '../models/Organization.model';
import { OrganizationMembershipModel } from '../models/OrganizationMembership.model';
import { UserModel } from '../models/User.model';
import { verifyAccessToken } from '../utils/jwt';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
}

export interface OrganizationContext {
  orgId: Types.ObjectId;
  organizationCode: string;
  orgStatus: OrgStatus;
  role: OrgRole;
  permissions: Permission[];
}

declare module 'express-serve-static-core' {
  interface Request {
    authUser?: AuthenticatedUser;
    orgContext?: OrganizationContext;
  }
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid Authorization header');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedError('Missing access token');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedError('Invalid or expired access token', 'INVALID_TOKEN');
    }

    const user = await UserModel.findById(payload.sub).lean().exec();
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedError('User account is inactive or not found', 'ACCOUNT_INACTIVE');
    }

    req.authUser = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      platformRole: user.platformRole,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireDeveloper(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.authUser) {
    next(new UnauthorizedError());
    return;
  }
  if (req.authUser.platformRole !== PlatformRole.DEVELOPER) {
    next(new ForbiddenError('Developer platform role required'));
    return;
  }
  next();
}

/**
 * Enforces strict tenant isolation:
 * Never trusts orgId without verifying active membership AND active organization status.
 * Developers do not bypass this check for organization-scoped resources.
 */
export async function requireOrgContext(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.authUser) {
      throw new UnauthorizedError();
    }

    const paramOrgId = Array.isArray(req.params.orgId)
      ? req.params.orgId[0]
      : req.params.orgId;
    const rawOrgId = req.header('x-organization-id') || paramOrgId;
    if (!rawOrgId || !Types.ObjectId.isValid(rawOrgId)) {
      throw new ValidationError('Valid x-organization-id header is required');
    }

    const orgId = new Types.ObjectId(rawOrgId);
    const userId = new Types.ObjectId(req.authUser.id);

    const [org, membership] = await Promise.all([
      OrganizationModel.findById(orgId).lean().exec(),
      OrganizationMembershipModel.findOne({
        orgId,
        userId,
        status: MembershipStatus.ACTIVE,
      })
        .lean()
        .exec(),
    ]);

    if (!membership) {
      throw new ForbiddenError(
        'Access denied: no active membership in this organization',
        'ORG_ACCESS_DENIED'
      );
    }

    if (!org || org.status !== OrgStatus.ACTIVE) {
      throw new ForbiddenError(
        `Organization is not active (status: ${org?.status ?? 'UNKNOWN'})`,
        'ORG_NOT_ACTIVE'
      );
    }

    req.orgContext = {
      orgId: org._id,
      organizationCode: org.organizationCode,
      orgStatus: org.status,
      role: membership.role,
      permissions: membership.permissions,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(...requiredPermissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.orgContext) {
      next(new ForbiddenError('Organization context required'));
      return;
    }

    const hasAll = requiredPermissions.every((p) =>
      req.orgContext!.permissions.includes(p)
    );
    if (!hasAll) {
      next(new ForbiddenError('Insufficient permissions for this action'));
      return;
    }

    next();
  };
}

export function requireAnyPermission(...allowedPermissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.orgContext) {
      next(new ForbiddenError('Organization context required'));
      return;
    }

    const hasAny = allowedPermissions.some((p) =>
      req.orgContext!.permissions.includes(p)
    );
    if (!hasAny) {
      next(new ForbiddenError('Insufficient permissions for this action'));
      return;
    }

    next();
  };
}
