module.exports = {
  apps: [
    {
      name: 'smiab-front',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3001',
      cwd: '/var/www/smiab/bienestar-printers-frontend',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '512M',
      watch: false,
      max_restarts: 10,
      restart_delay: 5000,
      min_uptime: '10s',
      kill_timeout: 10000,
      listen_timeout: 20000,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/root/.pm2/logs/smiab-front-error.log',
      out_file: '/root/.pm2/logs/smiab-front-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    },
  ],
};
