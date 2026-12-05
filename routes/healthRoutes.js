const express = require('express');
const { checkDatabaseHealth } = require('../config/database');

const router = express.Router();

router.get('/health', async (req, res, next) => {
  try {
    const isHealthy = await checkDatabaseHealth();
    if (!isHealthy) {
      const err = new Error('Database health check failed');
      err.status = 500;
      return next(err);
    }

    return res.status(200).json({
      status: 'ok',
      message: 'HITS Quiz Portal API is running',
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
