export { createIdentityModule } from './module.ts';
export type { IdentityFacade } from './facade.ts';
export type { IdentityContext } from './application/ports.ts';
export { inMemoryIdentityPersistence } from './adapters/out/persistence/in_memory.ts';
export { postgresIdentityPersistence } from './adapters/out/persistence/postgres.ts';
export { identitySchema } from './adapters/out/persistence/postgres_schema.ts';
