import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
        // Contract tests share one PostgreSQL database.
        fileParallelism: false,
    },
});
