const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// @noble/*, @scure/*, @solana/kit and @x402/* publish `exports` maps (with .js subpaths and a "react-native" condition).
config.resolver.unstable_enablePackageExports = true;

// Neutralise the server-only dynamic import inside @x402/core (Hermes cannot compile import()).
config.transformer.babelTransformerPath = require.resolve('./metro.transformer.js');

module.exports = config;
