const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = function configureDevelopmentAPI(app) {
  if (process.env.REACT_APP_USE_EMULATORS === 'true') {
    app.use(
      createProxyMiddleware({
        pathFilter: '/api/v1/**',
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      }),
    );
  }
};
