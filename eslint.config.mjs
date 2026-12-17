import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.ava-workspace/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
