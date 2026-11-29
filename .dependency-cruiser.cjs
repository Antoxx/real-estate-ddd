/**
 * Architecture rules. `npm run lint` fails when a dependency crosses a layer or a module boundary.
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
    forbidden: [
        {
            name: 'no-circular',
            severity: 'error',
            from: {},
            to: { circular: true },
        },
        {
            name: 'kernel-is-pure',
            comment: 'The shared kernel depends on nothing, not even on npm packages.',
            severity: 'error',
            from: { path: '^src/shared/kernel' },
            to: { pathNot: '^src/shared/kernel' },
        },
        {
            name: 'shared-does-not-know-modules',
            severity: 'error',
            from: { path: '^src/shared' },
            to: { path: '^src/modules' },
        },
        {
            name: 'domain-is-pure',
            comment: 'A domain layer imports only its own domain and the shared kernel.',
            severity: 'error',
            from: { path: '^src/modules/([^/]+)/domain' },
            to: { pathNot: ['^src/modules/$1/domain', '^src/shared/kernel'] },
        },
        {
            name: 'application-depends-inwards',
            comment: 'Use cases see the domain, their own ports and shared ports. No adapters, no npm packages.',
            severity: 'error',
            from: { path: '^src/modules/([^/]+)/application' },
            to: {
                pathNot: ['^src/modules/$1/(domain|application)', '^src/shared/(kernel|application)'],
            },
        },
        {
            name: 'modules-talk-through-index',
            comment: 'Another module is reachable only through its index.ts or its events.ts contract.',
            severity: 'error',
            from: { path: '^src/modules/([^/]+)/' },
            to: {
                path: '^src/modules/',
                pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/(index|events)\\.ts$'],
            },
        },
        {
            name: 'events-contract-is-pure',
            comment: 'events.ts only re-exports event types of its own domain, so depending on it is free.',
            severity: 'error',
            from: { path: '^src/modules/([^/]+)/events\\.ts$' },
            to: { pathNot: '^src/modules/$1/domain/' },
        },
        {
            name: 'main-uses-module-index',
            severity: 'error',
            from: { path: '^src/main' },
            to: { path: '^src/modules/', pathNot: '^src/modules/[^/]+/index\\.ts$' },
        },
    ],
    options: {
        doNotFollow: { path: 'node_modules' },
        exclude: { path: '\\.spec\\.ts$' },
        tsPreCompilationDeps: true,
        tsConfig: { fileName: 'tsconfig.json' },
    },
};
