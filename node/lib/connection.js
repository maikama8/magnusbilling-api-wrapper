/**
 * ConnectionManager - MySQL connection pool with optional SSH tunnel
 */

const mysql = require('mysql2/promise');
const net = require('net');

class ConnectionManager {
    constructor(config, logger) {
        this.config = config;
        this.logger = logger;
        this.pool = null;
        this.sshClient = null;
        this.proxyServer = null;
        this.proxyPort = null;
    }

    async connect() {
        const needsTunnel = !!(this.config.ssh && this.config.ssh.username);

        if (needsTunnel) {
            await this._createSSHTunnel();
        }

        const dbHost = needsTunnel ? '127.0.0.1' : (this.config.db.host || '127.0.0.1');
        const dbPort = needsTunnel ? this.proxyPort : (this.config.db.port || 3306);

        this.pool = mysql.createPool({
            host: dbHost,
            port: dbPort,
            user: this.config.db.user,
            password: this.config.db.password,
            database: this.config.db.database || 'mbilling',
            waitForConnections: true,
            connectionLimit: this.config.db.connectionLimit || 10,
            queueLimit: 0,
            connectTimeout: 10000,
            enableKeepAlive: true,
            keepAliveInitialDelay: 10000
        });

        // Test connection
        const conn = await this.pool.getConnection();
        conn.release();

        this.logger.info(`Connected${needsTunnel ? ' via SSH tunnel' : ''} to ${dbHost}:${dbPort}`);
        return true;
    }

    async _createSSHTunnel() {
        let Client;
        try {
            Client = require('ssh2').Client;
        } catch {
            throw new Error(
                'SSH tunneling requires the "ssh2" package. Install with: npm install ssh2'
            );
        }

        const ssh = this.config.ssh;
        this.sshClient = new Client();

        await new Promise((resolve, reject) => {
            this.sshClient.on('ready', resolve);
            this.sshClient.on('error', reject);

            const connectOpts = {
                host: ssh.host,
                port: ssh.port || 22,
                username: ssh.username,
                readyTimeout: 10000,
                keepaliveInterval: 60000,
                keepaliveCountMax: 3
            };

            if (ssh.privateKey) {
                connectOpts.privateKey = ssh.privateKey;
            } else if (ssh.password) {
                connectOpts.password = ssh.password;
            }

            this.sshClient.connect(connectOpts);
        });

        // Create local TCP proxy server
        const remotePort = this.config.db.port || 3306;
        this.proxyServer = net.createServer((sock) => {
            this.sshClient.forwardOut(
                sock.remoteAddress || '127.0.0.1',
                sock.remotePort || 0,
                '127.0.0.1',
                remotePort,
                (err, stream) => {
                    if (err) { sock.end(); return; }
                    sock.pipe(stream).pipe(sock);
                    stream.on('error', () => sock.end());
                    sock.on('error', () => stream.end());
                }
            );
        });

        await new Promise((resolve, reject) => {
            this.proxyServer.listen(0, '127.0.0.1', () => {
                this.proxyPort = this.proxyServer.address().port;
                this.logger.info(`SSH tunnel established: 127.0.0.1:${this.proxyPort} -> ${ssh.host}:${remotePort}`);
                resolve();
            });
            this.proxyServer.on('error', reject);
        });
    }

    async query(sql, params = []) {
        if (!this.pool) throw new Error('Not connected. Call connect() first.');
        const [rows] = await this.pool.execute(sql, params);
        return rows;
    }

    async close() {
        if (this.pool) {
            await this.pool.end();
            this.pool = null;
        }
        if (this.proxyServer) {
            this.proxyServer.close();
            this.proxyServer = null;
        }
        if (this.sshClient) {
            this.sshClient.end();
            this.sshClient = null;
        }
        this.logger.info('Connection closed');
    }
}

module.exports = { ConnectionManager };
