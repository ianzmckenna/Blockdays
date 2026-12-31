// The lint rules: `npm run lint` checks them, and `npm run lint:fix` also fixes what it can.
import css from '@eslint/css';
import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import { defineConfig, globalIgnores, includeIgnoreFile } from 'eslint/config';
import globals from 'globals';
import path from 'node:path';

// The page's scripts aren't modules, so that the game opens without a server. They share these names instead: what each
// file in public/js is there for. Anything else at the top of a file is only for that file.
const PAGE_GLOBALS = [
  'THREE', 'Settings', 'Dates', 'Puzzle', 'Shapes', 'createLayout', 'createPaints', 'createRendering', 'createCamera',
  'createFlatRendering', 'createFlatCamera', 'GLIDE', 'LIGHTING', 'Sun', 'createResetKey', 'moveSpring', 'createMotion',
  'createCrossing', 'createScene', 'Store', 'Account', 'SavedHistory', 'Rules', 'Page', 'Board',
  'createDialogs', 'createResults', 'Records', 'createBubble', 'createBadge', 'createCalendar', 'createArchive', 'createProfileMotion', 'createDayStrip',
  'listenForSwipes', 'createProfile',
  'createMoves', 'createHintPrompt', 'createInput',
];
const ADMIN_GLOBALS = ['createAdminPanel', 'takeOverScene', 'LightingAdmin', 'IntroAdmin'];

const readonly = (names) => Object.fromEntries(names.map((name) => [name, 'readonly']));

// Parts of `window` that are easy to use by accident, by forgetting to declare a variable with the same name.
const EASILY_CONFUSED = [
  'blur', 'close', 'closed', 'event', 'external', 'find', 'focus', 'frames', 'history', 'length', 'name', 'open', 'opener',
  'origin', 'parent', 'print', 'screen', 'scroll', 'self', 'status', 'stop', 'toolbar', 'top',
];

export default defineConfig([
  // What git leaves out, other people's code, and Claude's own checkouts.
  includeIgnoreFile(path.join(import.meta.dirname, '.gitignore')),
  globalIgnores(['public/vendor/', '.claude/']),

  {
    files: ['**/*.js', '**/*.mjs'],
    extends: [
      js.configs.recommended,
      stylistic.configs.customize({ semi: true, braceStyle: '1tbs', arrowParens: true }),
    ],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Likely mistakes.
      'array-callback-return': 'error',
      'consistent-return': 'error',
      'eqeqeq': 'error',
      'no-implied-eval': 'error',
      'no-promise-executor-return': 'error',
      'no-self-compare': 'error',
      'no-shadow': 'error',
      'no-template-curly-in-string': 'error',
      'no-unmodified-loop-condition': 'error',
      'no-unreachable-loop': 'error',
      'no-unused-expressions': 'error',
      'no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_$' }],
      'no-use-before-define': ['error', { functions: false, variables: false }],
      'require-await': 'error',

      // Easier to read.
      'complexity': ['error', 16],
      'curly': ['error', 'multi-line'],
      'max-depth': ['error', 4],
      'no-else-return': 'error',
      'no-implicit-coercion': 'error',
      'no-lonely-if': 'error',
      'no-multi-assign': 'error',
      'no-nested-ternary': 'error',
      'no-param-reassign': 'error',
      'no-unneeded-ternary': 'error',
      'no-useless-return': 'error',
      'no-var': 'error',
      'object-shorthand': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-const': 'error',
      'prefer-template': 'error',

      // Layout.
      '@stylistic/list-style': 'off',
      '@stylistic/max-len': ['error', { code: 120, ignoreStrings: true, ignoreUrls: true, ignoreRegExpLiterals: true }],
      '@stylistic/max-statements-per-line': ['error', { max: 2 }], // for short functions, such as event listeners
    },
  },

  {
    files: ['public/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      // `module` is for the files that the tests also load on their own, with require.
      globals: { ...globals.browser, ...readonly(PAGE_GLOBALS), firebase: 'readonly', module: 'readonly' },
    },
    rules: {
      'no-redeclare': ['error', { builtinGlobals: false }], // Each file declares its own part of PAGE_GLOBALS.
      'no-restricted-globals': ['error', ...EASILY_CONFUSED],
      'no-unused-vars': ['error', {
        ignoreRestSiblings: true,
        argsIgnorePattern: '^_',
        varsIgnorePattern: `^(_|${[...PAGE_GLOBALS, ...ADMIN_GLOBALS].join('|')})$`,
      }],
    },
  },
  {
    files: ['public/admin/*.js', 'public/js/game.js'],
    languageOptions: { globals: readonly(ADMIN_GLOBALS) },
  },

  {
    files: ['public/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },

  {
    files: ['test/**/*.js', 'testing/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: {
      // Test data is often clearer on one line.
      '@stylistic/max-len': ['error', { code: 160, ignoreStrings: true, ignoreUrls: true, ignoreRegExpLiterals: true }],
    },
  },

  {
    files: ['public/**/*.css'],
    plugins: { css },
    language: 'css/css',
    extends: ['css/recommended'],
    rules: {
      // Many variables get their values from scripts, or from another file.
      'css/no-invalid-properties': ['error', { allowUnknownVariables: true }],
      // Features that every current browser has. The exceptions still work without them.
      'css/use-baseline': ['error', { available: 'newly', allowProperties: ['accent-color', 'user-select'] }],
    },
  },
]);
