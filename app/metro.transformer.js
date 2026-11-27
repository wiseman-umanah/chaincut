// @x402/core ships a server-only dynamic `import(PAYWALL_PACKAGE)` in a chunk the client also pulls in.
// Hermes cannot compile dynamic import(), so neutralise that one expression (it is never called by the app).
const upstream = require('@expo/metro-config/babel-transformer');

module.exports.transform = function transform(props) {
  if (props.filename.includes('/@x402/core/')) {
    props = {
      ...props,
      src: props.src.replace(/import\(\s*\/\*\s*webpackIgnore:\s*true\s*\*\/\s*PAYWALL_PACKAGE\s*\)/g, "Promise.reject(new Error('paywall is not available in the app'))"),
    };
  }
  return upstream.transform(props);
};
