export { createPropertyModule } from './module.ts';
export type { PropertyFacade, PropertyView } from './facade.ts';
export type { PropertyContext } from './application/ports.ts';
export { inMemoryPropertyPersistence } from './adapters/out/persistence/in_memory.ts';
export { postgresPropertyPersistence } from './adapters/out/persistence/postgres.ts';
export { propertySchema } from './adapters/out/persistence/postgres_schema.ts';
