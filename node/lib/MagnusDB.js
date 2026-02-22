/**
 * MagnusDB - Node.js database wrapper for MagnusBilling
 *
 * Provides direct MySQL access to all MagnusBilling tables including
 * users, CDR, SIP accounts, DIDs, plans, rates, trunks, and more.
 *
 * @author Zarachtech (https://github.com/maikama8)
 * @license MIT
 */

const crypto = require('crypto');
const { ConnectionManager } = require('./connection');

const DEFAULT_LOGGER = {
    info: () => {},
    warn: () => {},
    error: () => {}
};

class MagnusDB {
    /**
     * @param {Object} config
     * @param {Object} config.db - Database configuration
     * @param {string} config.db.host - MySQL host (default: MAGNUS_DB_HOST or 127.0.0.1)
     * @param {number} config.db.port - MySQL port (default: MAGNUS_DB_LOCAL_PORT or 3306)
     * @param {string} config.db.user - MySQL user (default: MAGNUS_DB_USER)
     * @param {string} config.db.password - MySQL password (default: MAGNUS_DB_PASS)
     * @param {string} config.db.database - Database name (default: MAGNUS_DB_NAME or mbilling)
     * @param {number} config.db.connectionLimit - Pool size (default: 10)
     * @param {Object} [config.ssh] - SSH tunnel configuration (optional)
     * @param {string} config.ssh.host - SSH host (default: MAGNUS_SSH_HOST or MAGNUS_DB_HOST)
     * @param {number} config.ssh.port - SSH port (default: 22)
     * @param {string} config.ssh.username - SSH username (default: MAGNUS_SSH_USER)
     * @param {string} config.ssh.password - SSH password (default: MAGNUS_SSH_PASS)
     * @param {string|Buffer} [config.ssh.privateKey] - SSH private key
     * @param {Object} [config.logger] - Logger with info/warn/error methods
     */
    constructor(config = {}) {
        const env = process.env;
        this._config = {
            db: {
                host: config.db?.host || env.MAGNUS_DB_HOST || '127.0.0.1',
                port: config.db?.port || parseInt(env.MAGNUS_DB_LOCAL_PORT) || 3306,
                user: config.db?.user || env.MAGNUS_DB_USER,
                password: config.db?.password || env.MAGNUS_DB_PASS,
                database: config.db?.database || env.MAGNUS_DB_NAME || 'mbilling',
                connectionLimit: config.db?.connectionLimit || 10
            }
        };

        // SSH config — only set if credentials are provided
        const sshUser = config.ssh?.username || env.MAGNUS_SSH_USER;
        if (sshUser) {
            this._config.ssh = {
                host: config.ssh?.host || env.MAGNUS_SSH_HOST || env.MAGNUS_DB_HOST,
                port: config.ssh?.port || parseInt(env.MAGNUS_SSH_PORT) || 22,
                username: sshUser,
                password: config.ssh?.password || env.MAGNUS_SSH_PASS,
                privateKey: config.ssh?.privateKey || null
            };
        }

        this._logger = config.logger || DEFAULT_LOGGER;
        this._conn = new ConnectionManager(this._config, this._logger);
        this._defaultPlanId = config.defaultPlanId || parseInt(env.DEFAULT_PLAN_ID) || 1;
    }

    /** Connect to the database */
    async connect() {
        return await this._conn.connect();
    }

    /** Close the connection */
    async close() {
        return await this._conn.close();
    }

    /** Execute a raw SQL query */
    async query(sql, params = []) {
        return await this._conn.query(sql, params);
    }

    // ==================== USER QUERIES ====================

    /** Get a user by username (includes password hash) */
    async getUserByUsername(username) {
        const rows = await this.query(
            `SELECT id, username, password, credit, active, creationdate, lastuse,
                    firstname, lastname, email, phone, mobile, city, country,
                    id_plan, id_group, typepaid, creditlimit, language,
                    calllimit, sipaccountlimit, expirationdate, enableexpire
             FROM pkg_user WHERE username = ?`, [username]
        );
        return rows[0] || null;
    }

    /** Get a user by ID */
    async getUserById(id) {
        const rows = await this.query(
            `SELECT id, username, credit, active, creationdate, lastuse,
                    firstname, lastname, email, phone, mobile, city, country,
                    id_plan, id_group, typepaid, creditlimit, language,
                    calllimit, sipaccountlimit, expirationdate, enableexpire
             FROM pkg_user WHERE id = ?`, [id]
        );
        return rows[0] || null;
    }

    /** Get user balance info */
    async getUserBalance(username) {
        const rows = await this.query(
            `SELECT id, username, credit, active, creationdate, lastuse, creditlimit
             FROM pkg_user WHERE username = ?`, [username]
        );
        return rows[0] || null;
    }

    /**
     * List users with pagination and filtering
     * @param {number} page
     * @param {number} limit
     * @param {Object} filter - { active, search, id_group }
     */
    async listUsers(page = 1, limit = 10, filter = {}) {
        let where = '1=1';
        const params = [];

        if (filter.active !== undefined) {
            where += ' AND active = ?';
            params.push(filter.active);
        }
        if (filter.search) {
            where += ' AND (username LIKE ? OR firstname LIKE ? OR lastname LIKE ? OR email LIKE ?)';
            const s = `%${filter.search}%`;
            params.push(s, s, s, s);
        }
        if (filter.id_group) {
            where += ' AND id_group = ?';
            params.push(filter.id_group);
        }

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_user WHERE ${where}`, params
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT id, username, credit, active, creationdate, lastuse,
                    firstname, lastname, email, phone, id_plan, id_group
             FROM pkg_user WHERE ${where}
             ORDER BY id DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, params
        );

        return { users: rows, total, page, totalPages: Math.ceil(total / limit) };
    }

    /**
     * Add or deduct credit from a user
     * @param {number} userId
     * @param {number} amount - Positive to add, negative to deduct
     * @param {string} description
     */
    async updateUserCredit(userId, amount, description = '') {
        await this.query(
            `UPDATE pkg_user SET credit = credit + ? WHERE id = ?`, [amount, userId]
        );
        await this.query(
            `INSERT INTO pkg_refill (id_user, credit, description, refill_type, payment, date)
             VALUES (?, ?, ?, 0, 1, NOW())`,
            [userId, amount, description || `Credit update: ${amount}`]
        );
        return await this.getUserById(userId);
    }

    /** Activate or deactivate a user */
    async setUserActive(userId, active) {
        await this.query(
            `UPDATE pkg_user SET active = ? WHERE id = ?`, [active ? 1 : 0, userId]
        );
        return await this.getUserById(userId);
    }

    /** Reset a user's password (SHA1 hashed) */
    async resetPassword(userId, newPassword) {
        const hashed = crypto.createHash('sha1').update(newPassword).digest('hex');
        await this.query(
            `UPDATE pkg_user SET password = ? WHERE id = ?`, [hashed, userId]
        );
        return await this.getUserById(userId);
    }

    /**
     * Update user profile fields
     * @param {number} userId
     * @param {Object} fields - Allowed: firstname, lastname, email, phone, country, city
     */
    async updateUserFields(userId, fields) {
        const allowed = ['firstname', 'lastname', 'email', 'phone', 'country', 'city'];
        const updates = [];
        const values = [];
        for (const [key, val] of Object.entries(fields)) {
            if (allowed.includes(key)) {
                updates.push(`${key} = ?`);
                values.push(val);
            }
        }
        if (!updates.length) return await this.getUserById(userId);
        values.push(userId);
        await this.query(
            `UPDATE pkg_user SET ${updates.join(', ')} WHERE id = ?`, values
        );
        return await this.getUserById(userId);
    }

    /** Get aggregate user statistics */
    async getUserStats() {
        const rows = await this.query(`
            SELECT
                COUNT(*) as total,
                SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) as active,
                SUM(CASE WHEN active = 0 THEN 1 ELSE 0 END) as inactive,
                SUM(credit) as totalCredit
            FROM pkg_user
        `);
        return rows[0];
    }

    /** Get sub-users of a parent (reseller) account */
    async getUsersByParent(parentUserId, page = 1, limit = 10) {
        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_user WHERE id_user = ? AND id != ?`,
            [parentUserId, parentUserId]
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT id, username, credit, active, creationdate, lastuse,
                    firstname, lastname, email, phone, id_plan, id_group
             FROM pkg_user WHERE id_user = ? AND id != ?
             ORDER BY id DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`,
            [parentUserId, parentUserId]
        );

        return { users: rows, total, page, totalPages: Math.ceil(total / limit) };
    }

    /** Check if a username is already taken */
    async isUsernameTaken(username) {
        const rows = await this.query(
            `SELECT id FROM pkg_user WHERE username = ?`, [username]
        );
        return rows.length > 0;
    }

    /** Generate a unique random 5-digit username */
    async generateUsername() {
        for (let i = 0; i < 50; i++) {
            const num = Math.floor(10000 + Math.random() * 90000);
            const username = String(num);
            const taken = await this.isUsernameTaken(username);
            if (!taken) return username;
        }
        throw new Error('Could not generate unique username after 50 attempts');
    }

    /** Generate a unique random 6-digit calling card PIN */
    async generateCallingCardPin() {
        for (let i = 0; i < 50; i++) {
            const pin = Math.floor(100000 + Math.random() * 900000);
            const rows = await this.query(
                `SELECT id FROM pkg_user WHERE callingcard_pin = ?`, [pin]
            );
            if (rows.length === 0) return pin;
        }
        throw new Error('Could not generate unique callingcard_pin after 50 attempts');
    }

    /**
     * Create a new MagnusBilling user
     * @param {Object} userData
     * @param {string} userData.password - Plain text password (will be SHA1 hashed)
     * @param {number} [userData.id_group=3] - 1=Admin, 2=Agent, 3=Client
     * @param {string} [userData.firstname]
     * @param {string} [userData.lastname]
     * @param {string} [userData.email]
     * @param {string} [userData.phone]
     * @param {string} [userData.city]
     * @param {string} [userData.country]
     * @param {number} [userData.id_plan] - Plan ID (default: DEFAULT_PLAN_ID)
     * @param {number} [userData.credit=0]
     * @returns {Object} Created user
     */
    async createUser(userData) {
        const hashedPassword = crypto.createHash('sha1').update(userData.password).digest('hex');
        const username = await this.generateUsername();
        const callingcardPin = await this.generateCallingCardPin();

        const result = await this.query(
            `INSERT INTO pkg_user
             (id_group, username, password, callingcard_pin, firstname, lastname,
              email, email2, phone, city, country, id_plan, credit, active, typepaid,
              creditlimit, language, calllimit, sipaccountlimit, cpslimit,
              calllimit_error, restriction)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'en', -1, -1, -1, '503', 0)`,
            [
                userData.id_group || 3,
                username,
                hashedPassword,
                callingcardPin,
                userData.firstname || '',
                userData.lastname || '',
                userData.email || `${username}@magnusbilling.local`,
                userData.email2 || '',
                userData.phone || '',
                userData.city || '',
                userData.country || '',
                userData.id_plan || this._defaultPlanId,
                userData.credit || 0
            ]
        );

        return await this.getUserById(result.insertId);
    }

    // ==================== AUTHENTICATION ====================

    /**
     * Verify a user's password
     * @returns {{ valid: boolean, message?: string, user?: Object }}
     */
    async verifyPassword(username, password) {
        const user = await this.getUserByUsername(username);
        if (!user) return { valid: false, message: 'User not found' };
        if (!user.active) return { valid: false, message: 'Account is inactive' };

        const storedPassword = user.password;
        const isSHA1 = /^[a-f0-9]{40}$/i.test(storedPassword);

        let isValid;
        if (isSHA1) {
            const inputHash = crypto.createHash('sha1').update(password).digest('hex');
            isValid = inputHash.toLowerCase() === storedPassword.toLowerCase();
        } else {
            isValid = password === storedPassword;
        }

        if (!isValid) return { valid: false, message: 'Invalid password' };

        return {
            valid: true,
            user: {
                id: user.id,
                username: user.username,
                id_group: user.id_group,
                role: this.getRoleName(user.id_group),
                active: user.active,
                credit: user.credit
            }
        };
    }

    /** Get role name from group ID: 1=admin, 2=agent, 3+=client */
    getRoleName(idGroup) {
        switch (idGroup) {
            case 1: return 'admin';
            case 2: return 'agent';
            default: return 'client';
        }
    }

    // ==================== CDR / CALL HISTORY ====================

    /**
     * Get call history for a user
     * @param {string} username
     * @param {number} page
     * @param {number} limit
     * @param {Object} filters - { dateFrom, dateTo, destination }
     */
    async getCallHistory(username, page = 1, limit = 10, filters = {}) {
        const user = await this.getUserByUsername(username);
        if (!user) return { cdr: [], total: 0, page, totalPages: 0 };

        let where = 'c.id_user = ?';
        const params = [user.id];

        if (filters.dateFrom) { where += ' AND c.starttime >= ?'; params.push(filters.dateFrom); }
        if (filters.dateTo) { where += ' AND c.starttime <= ?'; params.push(filters.dateTo); }
        if (filters.destination) {
            where += ' AND (c.calledstation LIKE ? OR p.destination LIKE ?)';
            params.push(`%${filters.destination}%`, `%${filters.destination}%`);
        }

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_cdr c LEFT JOIN pkg_prefix p ON c.id_prefix = p.id WHERE ${where}`, params
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT c.id, c.callerid, c.calledstation, c.starttime, c.sessiontime,
                    c.real_sessiontime, c.sessionbill, c.buycost, c.uniqueid,
                    c.terminatecauseid, c.src,
                    COALESCE(p.destination, '') AS destination
             FROM pkg_cdr c
             LEFT JOIN pkg_prefix p ON c.id_prefix = p.id
             WHERE ${where}
             ORDER BY c.starttime DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, params
        );

        return { cdr: rows, total, page, totalPages: Math.ceil(total / limit), hasMore: page * limit < total };
    }

    /**
     * Search CDR records across all users
     * @param {Object} filters - { username, calledstation, callerid, dateFrom, dateTo }
     */
    async searchCDR(filters = {}, page = 1, limit = 10) {
        let where = '1=1';
        const params = [];

        if (filters.username) {
            const user = await this.getUserByUsername(filters.username);
            if (user) { where += ' AND c.id_user = ?'; params.push(user.id); }
        }
        if (filters.calledstation) { where += ' AND c.calledstation LIKE ?'; params.push(`%${filters.calledstation}%`); }
        if (filters.callerid) { where += ' AND c.callerid LIKE ?'; params.push(`%${filters.callerid}%`); }
        if (filters.dateFrom) { where += ' AND c.starttime >= ?'; params.push(filters.dateFrom); }
        if (filters.dateTo) { where += ' AND c.starttime <= ?'; params.push(filters.dateTo); }

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_cdr c WHERE ${where}`, params
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT c.id, c.callerid, c.calledstation, c.starttime, c.sessiontime,
                    c.sessionbill, c.buycost, c.uniqueid, c.terminatecauseid, c.src,
                    COALESCE(p.destination, '') AS destination, u.username
             FROM pkg_cdr c
             LEFT JOIN pkg_user u ON c.id_user = u.id
             LEFT JOIN pkg_prefix p ON c.id_prefix = p.id
             WHERE ${where}
             ORDER BY c.starttime DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, params
        );

        return { cdr: rows, total, page, totalPages: Math.ceil(total / limit), hasMore: page * limit < total };
    }

    /** Get aggregate CDR statistics */
    async getCDRStats() {
        const rows = await this.query(`
            SELECT COUNT(*) as totalCalls, SUM(sessiontime) as totalDuration,
                   SUM(sessionbill) as totalBilled,
                   COUNT(CASE WHEN DATE(starttime) = CURDATE() THEN 1 END) as todayCalls,
                   SUM(CASE WHEN DATE(starttime) = CURDATE() THEN sessionbill ELSE 0 END) as todayRevenue
            FROM pkg_cdr
        `);
        return rows[0];
    }

    // ==================== ONLINE CALLS ====================

    /** Get online calls (optionally filtered by username) */
    async getOnlineCalls(username = null) {
        let where = '1=1';
        const params = [];

        if (username) {
            const user = await this.getUserByUsername(username);
            if (user) { where += ' AND co.id_user = ?'; params.push(user.id); }
        }

        const rows = await this.query(
            `SELECT co.id, co.uniqueid, co.sip_account, co.canal, co.tronco,
                    co.ndiscado, co.codec, co.status, co.duration, co.from_ip,
                    co.server, u.username
             FROM pkg_call_online co
             LEFT JOIN pkg_user u ON co.id_user = u.id
             WHERE ${where}
             ORDER BY co.duration DESC`, params
        );

        return { calls: rows, total: rows.length };
    }

    /** Get online calls for a specific user */
    async getOnlineCallsForUser(username) {
        const user = await this.getUserByUsername(username);
        if (!user) return { calls: [], total: 0 };

        const rows = await this.query(
            `SELECT id, uniqueid, sip_account, canal, tronco, ndiscado,
                    codec, status, duration, from_ip, server
             FROM pkg_call_online WHERE id_user = ?
             ORDER BY duration DESC`, [user.id]
        );

        return { calls: rows, total: rows.length };
    }

    /** Get count of online calls */
    async getOnlineCallsCount() {
        const rows = await this.query(`SELECT COUNT(*) as total FROM pkg_call_online`);
        return rows[0].total;
    }

    // ==================== SIP ACCOUNTS ====================

    /** Get SIP accounts for a user */
    async getSipAccounts(username) {
        const user = await this.getUserByUsername(username);
        if (!user) return [];

        return await this.query(
            `SELECT id, name, secret, host, port, callerid, context,
                    allow, status, regseconds, ipaddr, fullcontact,
                    useragent, nat, dtmfmode, dial_timeout, description
             FROM pkg_sip WHERE id_user = ?
             ORDER BY id`, [user.id]
        );
    }

    /** Get all SIP accounts with pagination */
    async getAllSipAccounts(page = 1, limit = 20) {
        const offset = (page - 1) * limit;
        const countRows = await this.query(`SELECT COUNT(*) as total FROM pkg_sip`);
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT s.id, s.name, s.host, s.port, s.callerid, s.status,
                    s.regseconds, s.ipaddr, s.useragent, s.description,
                    u.username, u.credit, u.active as user_active
             FROM pkg_sip s
             LEFT JOIN pkg_user u ON s.id_user = u.id
             ORDER BY s.id DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`
        );

        return { sips: rows, total, page, totalPages: Math.ceil(total / limit) };
    }

    /** Update caller ID for a SIP account */
    async updateCallerID(sipId, callerid) {
        await this.query(`UPDATE pkg_sip SET callerid = ? WHERE id = ?`, [callerid, sipId]);
    }

    /**
     * Create a SIP account for a user
     * @param {number} userId
     * @param {string} sipName - SIP username
     * @param {string} sipSecret - SIP password
     */
    async createSipAccount(userId, sipName, sipSecret) {
        const result = await this.query(
            `INSERT INTO pkg_sip
             (id_user, name, secret, host, allow, context, nat, dtmfmode, port, type, disallow, qualify, status)
             VALUES (?, ?, ?, 'dynamic', 'g729,ulaw,alaw,gsm', 'billing', 'force_rport,comedia', 'RFC2833', 5060, 'friend', 'all', 'yes', 1)`,
            [userId, sipName, sipSecret]
        );
        return { id: result.insertId, name: sipName, secret: sipSecret };
    }

    // ==================== DIDs ====================

    /** Get DIDs assigned to a user */
    async getUserDIDs(username) {
        const user = await this.getUserByUsername(username);
        if (!user) return [];

        return await this.query(
            `SELECT id, did, callerid, creationdate, startingdate,
                    expirationdate, activated, description, country,
                    fixrate, billingtype, connection_charge
             FROM pkg_did WHERE id_user = ?
             ORDER BY creationdate DESC`, [user.id]
        );
    }

    /** Get available (unassigned) DIDs */
    async getAvailableDIDs(page = 1, limit = 10, country = null) {
        let where = '(id_user IS NULL OR id_user = 0) AND activated = 1 AND reserved = 0';
        const params = [];

        if (country) { where += ' AND country LIKE ?'; params.push(`%${country}%`); }

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_did WHERE ${where}`, params
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT id, did, callerid, country, fixrate, connection_charge,
                    selling_rate_1, description, creationdate
             FROM pkg_did WHERE ${where}
             ORDER BY country, did LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, params
        );

        return { dids: rows, total, page, totalPages: Math.ceil(total / limit), hasMore: page * limit < total };
    }

    /** Get all DIDs with pagination */
    async getAllDIDs(page = 1, limit = 20) {
        const offset = (page - 1) * limit;
        const countRows = await this.query(`SELECT COUNT(*) as total FROM pkg_did`);
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT d.id, d.did, d.callerid, d.country, d.activated, d.reserved,
                    d.fixrate, d.creationdate, d.expirationdate, d.description,
                    u.username
             FROM pkg_did d LEFT JOIN pkg_user u ON d.id_user = u.id
             ORDER BY d.id DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`
        );

        return { dids: rows, total, page, totalPages: Math.ceil(total / limit) };
    }

    // ==================== PLANS ====================

    /** Get the plan assigned to a user */
    async getUserPlan(username) {
        const user = await this.getUserByUsername(username);
        if (!user || !user.id_plan) return null;

        const rows = await this.query(
            `SELECT id, name, lcrtype, creationdate, signup, ini_credit, techprefix
             FROM pkg_plan WHERE id = ?`, [user.id_plan]
        );
        return rows[0] || null;
    }

    /** Get all plans with user counts */
    async getAllPlans() {
        return await this.query(
            `SELECT p.id, p.name, p.lcrtype, p.creationdate, p.signup, p.ini_credit,
                    COUNT(u.id) as userCount
             FROM pkg_plan p LEFT JOIN pkg_user u ON u.id_plan = p.id
             GROUP BY p.id ORDER BY p.name`
        );
    }

    // ==================== RATES ====================

    /**
     * Get calling rates for a plan
     * @param {number} planId
     * @param {number} page
     * @param {number} limit
     * @param {string} [search] - Filter by destination or prefix
     */
    async getRatesForPlan(planId, page = 1, limit = 10, search = null) {
        let where = 'r.id_plan = ? AND r.status = 1';
        const params = [planId];

        if (search) {
            where += ' AND (p.destination LIKE ? OR p.prefix LIKE ?)';
            params.push(`%${search}%`, `%${search}%`);
        }

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_rate r
             LEFT JOIN pkg_prefix p ON r.id_prefix = p.id WHERE ${where}`, params
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT r.id, r.rateinitial, r.initblock, r.billingblock,
                    r.connectcharge, r.disconnectcharge, r.minimal_time_charge,
                    p.prefix, p.destination
             FROM pkg_rate r LEFT JOIN pkg_prefix p ON r.id_prefix = p.id
             WHERE ${where}
             ORDER BY p.destination ASC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, params
        );

        return { rates: rows, total, page, totalPages: Math.ceil(total / limit), hasMore: page * limit < total };
    }

    /** Get calling rates for a user (based on their plan) */
    async getUserRates(username, page = 1, limit = 10, search = null) {
        const user = await this.getUserByUsername(username);
        if (!user || !user.id_plan) return { rates: [], total: 0, page, totalPages: 0 };
        return await this.getRatesForPlan(user.id_plan, page, limit, search);
    }

    // ==================== REFILLS / TOP-UPS ====================

    /** Get refill/top-up history for a user */
    async getRefills(username, page = 1, limit = 10) {
        const user = await this.getUserByUsername(username);
        if (!user) return { refills: [], total: 0, page, totalPages: 0 };

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_refill WHERE id_user = ?`, [user.id]
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT id, credit, date, description, refill_type, payment
             FROM pkg_refill WHERE id_user = ?
             ORDER BY date DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, [user.id]
        );

        return { refills: rows, total, page, totalPages: Math.ceil(total / limit), hasMore: page * limit < total };
    }

    /** Get all refills with filtering */
    async getAllRefills(page = 1, limit = 20, filters = {}) {
        let where = '1=1';
        const params = [];

        if (filters.username) {
            const user = await this.getUserByUsername(filters.username);
            if (user) { where += ' AND r.id_user = ?'; params.push(user.id); }
        }
        if (filters.dateFrom) { where += ' AND r.date >= ?'; params.push(filters.dateFrom); }
        if (filters.dateTo) { where += ' AND r.date <= ?'; params.push(filters.dateTo); }

        const offset = (page - 1) * limit;
        const countRows = await this.query(
            `SELECT COUNT(*) as total FROM pkg_refill r WHERE ${where}`, params
        );
        const total = countRows[0].total;

        const rows = await this.query(
            `SELECT r.id, r.credit, r.date, r.description, r.refill_type, r.payment,
                    u.username
             FROM pkg_refill r LEFT JOIN pkg_user u ON r.id_user = u.id
             WHERE ${where}
             ORDER BY r.date DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`, params
        );

        return { refills: rows, total, page, totalPages: Math.ceil(total / limit) };
    }

    // ==================== TRUNKS ====================

    /** Get all VoIP trunks */
    async getTrunks() {
        return await this.query(
            `SELECT t.id, t.trunkcode, t.host, t.providertech, t.providerip,
                    t.status, t.creationdate, t.removeprefix, t.trunkprefix,
                    t.call_answered, t.call_total, t.maxuse, t.inuse,
                    p.provider_name
             FROM pkg_trunk t LEFT JOIN pkg_provider p ON t.id_provider = p.id
             ORDER BY t.id`
        );
    }

    /** Get trunk error logs */
    async getTrunkErrors(page = 1, limit = 20) {
        const offset = (page - 1) * limit;
        return await this.query(
            `SELECT te.*, t.trunkcode
             FROM pkg_trunk_error te LEFT JOIN pkg_trunk t ON te.id_trunk = t.id
             ORDER BY te.id DESC LIMIT ${parseInt(limit)} OFFSET ${parseInt(offset)}`
        );
    }

    // ==================== SYSTEM STATS ====================

    /** Get daily call statistics */
    async getDailyStats(days = 7) {
        return await this.query(
            `SELECT day, sessiontime, aloc_all_calls, nbcall, buycost, sessionbill,
                    nbcall_fail, lucro
             FROM pkg_cdr_summary_day ORDER BY day DESC LIMIT ?`, [days]
        );
    }

    /** Get monthly call statistics */
    async getMonthlyStats(months = 6) {
        return await this.query(
            `SELECT month, sessiontime, aloc_all_calls, nbcall, buycost, sessionbill,
                    nbcall_fail, lucro
             FROM pkg_cdr_summary_month ORDER BY month DESC LIMIT ?`, [months]
        );
    }

    /** Get full system overview */
    async getSystemOverview() {
        const [userStats, onlineCalls, todayCdr, totalDids, activeTrunks] = await Promise.all([
            this.query(`SELECT COUNT(*) as totalUsers, SUM(CASE WHEN active=1 THEN 1 ELSE 0 END) as activeUsers, SUM(credit) as totalCredit FROM pkg_user`),
            this.query(`SELECT COUNT(*) as total FROM pkg_call_online`),
            this.query(`SELECT COUNT(*) as calls, COALESCE(SUM(sessionbill),0) as revenue, COALESCE(SUM(sessiontime),0) as minutes FROM pkg_cdr WHERE DATE(starttime) = CURDATE()`),
            this.query(`SELECT COUNT(*) as total FROM pkg_did`),
            this.query(`SELECT COUNT(*) as total FROM pkg_trunk WHERE status = 1`)
        ]);

        return {
            users: userStats[0],
            onlineCalls: onlineCalls[0].total,
            today: todayCdr[0],
            totalDids: totalDids[0].total,
            activeTrunks: activeTrunks[0].total
        };
    }

    // ==================== PAYMENT METHODS ====================

    /** Get active payment methods */
    async getActivePaymentMethods() {
        return await this.query(
            `SELECT id, payment_method, active, show_name, country, min, max
             FROM pkg_method_pay WHERE active = 1`
        );
    }
}

module.exports = { MagnusDB };
