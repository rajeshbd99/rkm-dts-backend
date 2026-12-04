import { ClientSession, FilterQuery, Model, Types, UpdateQuery } from 'mongoose';

export interface OrgScopedDocument {
  orgId: Types.ObjectId;
}

/**
 * Base repository enforcing organization-level data isolation on every query.
 * All organization-owned collections must extend or use this scoped pattern.
 */
export class BaseOrgScopedRepository<T extends OrgScopedDocument> {
  constructor(protected readonly model: Model<T>) {}

  protected scopeFilter(orgId: Types.ObjectId, filter: FilterQuery<T> = {}): FilterQuery<T> {
    return { ...filter, orgId };
  }

  async findByIdInOrg(
    orgId: Types.ObjectId,
    id: Types.ObjectId | string,
    session?: ClientSession
  ): Promise<T | null> {
    return this.model
      .findOne(this.scopeFilter(orgId, { _id: id } as FilterQuery<T>))
      .session(session ?? null)
      .exec();
  }

  async findManyInOrg(
    orgId: Types.ObjectId,
    filter: FilterQuery<T> = {},
    options: { skip?: number; limit?: number; sort?: Record<string, 1 | -1> } = {}
  ): Promise<T[]> {
    return this.model
      .find(this.scopeFilter(orgId, filter))
      .sort(options.sort ?? { createdAt: -1 })
      .skip(options.skip ?? 0)
      .limit(options.limit ?? 50)
      .exec();
  }

  async countInOrg(orgId: Types.ObjectId, filter: FilterQuery<T> = {}): Promise<number> {
    return this.model.countDocuments(this.scopeFilter(orgId, filter)).exec();
  }

  async updateOneInOrg(
    orgId: Types.ObjectId,
    id: Types.ObjectId | string,
    update: UpdateQuery<T>,
    session?: ClientSession
  ): Promise<T | null> {
    return this.model
      .findOneAndUpdate(
        this.scopeFilter(orgId, { _id: id } as FilterQuery<T>),
        update,
        { new: true, runValidators: true, session }
      )
      .exec();
  }
}
