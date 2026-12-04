import mongoose from 'mongoose';
import { env } from './env';
import { logger } from './logger';

export interface DatabaseStatus {
  connected: boolean;
  readyState: number;
  replicaSetSupported: boolean;
  replicaSetName: string | null;
}

export async function connectDatabase(uri: string = env.MONGODB_URI): Promise<void> {
  mongoose.set('strictQuery', true);

  mongoose.connection.on('error', (err: Error) => {
    // Log error message only; never log connection URI or credentials
    logger.error({ message: err.message }, 'MongoDB runtime connection error');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB connection disconnected');
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB connection reconnected');
  });

  await mongoose.connect(uri, {
    maxPoolSize: 20,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });
  logger.info('Connected to MongoDB');
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}

export async function checkReplicaSetSupport(): Promise<{
  supported: boolean;
  setName: string | null;
}> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return { supported: false, setName: null };
  }
  try {
    const admin = mongoose.connection.db.admin();
    const hello = await admin.command({ hello: 1 });
    const setName = typeof hello.setName === 'string' ? hello.setName : null;
    const isMongos = hello.msg === 'isdbgrid';
    return {
      supported: Boolean(setName) || isMongos,
      setName,
    };
  } catch (error) {
    logger.warn({ err: error }, 'Failed to inspect MongoDB replica-set status');
    return { supported: false, setName: null };
  }
}

export async function getDatabaseStatus(): Promise<DatabaseStatus> {
  const readyState = mongoose.connection.readyState;
  const connected = readyState === 1;
  if (!connected) {
    return {
      connected: false,
      readyState,
      replicaSetSupported: false,
      replicaSetName: null,
    };
  }
  const rs = await checkReplicaSetSupport();
  return {
    connected: true,
    readyState,
    replicaSetSupported: rs.supported,
    replicaSetName: rs.setName,
  };
}
