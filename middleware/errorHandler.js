function apiNotFoundHandler(req, res) {
  return res.status(404).json({
    status: 'error',
    message: 'API endpoint not found',
  });
}

function errorHandler(err, req, res, next) {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      status: 'error',
      message: 'Invalid JSON request body',
    });
  }

  const statusCode = err.status || 500;
  const isProd = process.env.NODE_ENV === 'production';

  if (statusCode >= 500) {
    console.error('Server error:', err.message);
  }

  return res.status(statusCode).json({
    status: 'error',
    message: isProd && statusCode >= 500 ? 'Internal server error' : err.message || 'Internal server error',
    ...(statusCode < 500 && err.code ? { code: err.code } : {}),
  });
}

module.exports = {
  apiNotFoundHandler,
  errorHandler,
};
