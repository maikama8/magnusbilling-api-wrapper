"""
MagnusDB - Python database wrapper for MagnusBilling.

Provides direct MySQL access to all MagnusBilling tables including
users, CDR, SIP accounts, DIDs, plans, rates, trunks, and more.

Author: Zarachtech (https://github.com/maikama8)
License: MIT
"""

import os
import hashlib
import random
import math
from .connection import ConnectionManager


class MagnusDB:
    """MagnusBilling database client.

    Usage:
        db = MagnusDB(db_host='127.0.0.1', db_user='root', db_password='secret')
        db.connect()
        user = db.get_user_by_username('12345')
        db.close()

    Context manager:
        with MagnusDB(db_host='127.0.0.1', db_user='root', db_password='secret') as db:
            user = db.get_user_by_username('12345')
    """

    def __init__(self, *, db_host=None, db_port=None, db_user=None,
                 db_password=None, db_name=None, db_connection_limit=None,
                 ssh_host=None, ssh_port=None, ssh_username=None,
                 ssh_password=None, ssh_private_key=None,
                 default_plan_id=None):
        env = os.environ

        config = {
            'db': {
                'host': db_host or env.get('MAGNUS_DB_HOST', '127.0.0.1'),
                'port': int(db_port or env.get('MAGNUS_DB_LOCAL_PORT', 3306)),
                'user': db_user or env.get('MAGNUS_DB_USER'),
                'password': db_password or env.get('MAGNUS_DB_PASS'),
                'database': db_name or env.get('MAGNUS_DB_NAME', 'mbilling'),
            }
        }

        ssh_user = ssh_username or env.get('MAGNUS_SSH_USER')
        if ssh_user:
            config['ssh'] = {
                'host': ssh_host or env.get('MAGNUS_SSH_HOST') or env.get('MAGNUS_DB_HOST'),
                'port': int(ssh_port or env.get('MAGNUS_SSH_PORT', 22)),
                'username': ssh_user,
                'password': ssh_password or env.get('MAGNUS_SSH_PASS'),
                'private_key': ssh_private_key,
            }

        self._conn = ConnectionManager(config)
        self._default_plan_id = int(default_plan_id or env.get('DEFAULT_PLAN_ID', 1))

    def __enter__(self):
        self.connect()
        return self

    def __exit__(self, *args):
        self.close()

    def connect(self):
        """Connect to the database."""
        self._conn.connect()

    def close(self):
        """Close the connection."""
        self._conn.close()

    def query(self, sql, params=None):
        """Execute a raw SQL query and return rows as list of dicts."""
        return self._conn.query(sql, params)

    def _execute(self, sql, params=None):
        """Execute a write query and return lastrowid."""
        return self._conn.execute(sql, params)

    # ==================== USER QUERIES ====================

    def get_user_by_username(self, username):
        """Get a user by username (includes password hash)."""
        rows = self.query(
            """SELECT id, username, password, credit, active, creationdate, lastuse,
                      firstname, lastname, email, phone, mobile, city, country,
                      id_plan, id_group, typepaid, creditlimit, language,
                      calllimit, sipaccountlimit, expirationdate, enableexpire
               FROM pkg_user WHERE username = %s""", (username,)
        )
        return rows[0] if rows else None

    def get_user_by_id(self, user_id):
        """Get a user by database ID."""
        rows = self.query(
            """SELECT id, username, credit, active, creationdate, lastuse,
                      firstname, lastname, email, phone, mobile, city, country,
                      id_plan, id_group, typepaid, creditlimit, language,
                      calllimit, sipaccountlimit, expirationdate, enableexpire
               FROM pkg_user WHERE id = %s""", (user_id,)
        )
        return rows[0] if rows else None

    def get_user_balance(self, username):
        """Get user balance information."""
        rows = self.query(
            """SELECT id, username, credit, active, creationdate, lastuse, creditlimit
               FROM pkg_user WHERE username = %s""", (username,)
        )
        return rows[0] if rows else None

    def list_users(self, page=1, limit=10, active=None, search=None, id_group=None):
        """List users with pagination and optional filters."""
        where = '1=1'
        params = []

        if active is not None:
            where += ' AND active = %s'
            params.append(active)
        if search:
            where += ' AND (username LIKE %s OR firstname LIKE %s OR lastname LIKE %s OR email LIKE %s)'
            s = f'%{search}%'
            params.extend([s, s, s, s])
        if id_group is not None:
            where += ' AND id_group = %s'
            params.append(id_group)

        offset = (page - 1) * limit
        count_rows = self.query(
            f'SELECT COUNT(*) as total FROM pkg_user WHERE {where}', params
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT id, username, credit, active, creationdate, lastuse,
                       firstname, lastname, email, phone, id_plan, id_group
                FROM pkg_user WHERE {where}
                ORDER BY id DESC LIMIT {int(limit)} OFFSET {int(offset)}""", params
        )

        return {'users': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit)}

    def update_user_credit(self, user_id, amount, description=''):
        """Add or deduct credit. Use negative amount to deduct."""
        self.query(
            'UPDATE pkg_user SET credit = credit + %s WHERE id = %s', (amount, user_id)
        )
        self.query(
            """INSERT INTO pkg_refill (id_user, credit, description, refill_type, payment, date)
               VALUES (%s, %s, %s, 0, 1, NOW())""",
            (user_id, amount, description or f'Credit update: {amount}')
        )
        return self.get_user_by_id(user_id)

    def set_user_active(self, user_id, active):
        """Activate or deactivate a user account."""
        self.query(
            'UPDATE pkg_user SET active = %s WHERE id = %s', (1 if active else 0, user_id)
        )
        return self.get_user_by_id(user_id)

    def reset_password(self, user_id, new_password):
        """Reset a user's password (SHA1 hashed)."""
        hashed = hashlib.sha1(new_password.encode()).hexdigest()
        self.query(
            'UPDATE pkg_user SET password = %s WHERE id = %s', (hashed, user_id)
        )
        return self.get_user_by_id(user_id)

    def update_user_fields(self, user_id, **fields):
        """Update user profile fields (firstname, lastname, email, phone, country, city)."""
        allowed = {'firstname', 'lastname', 'email', 'phone', 'country', 'city'}
        updates = []
        values = []
        for key, val in fields.items():
            if key in allowed:
                updates.append(f'{key} = %s')
                values.append(val)
        if not updates:
            return self.get_user_by_id(user_id)
        values.append(user_id)
        self.query(
            f"UPDATE pkg_user SET {', '.join(updates)} WHERE id = %s", values
        )
        return self.get_user_by_id(user_id)

    def get_user_stats(self):
        """Get aggregate user statistics."""
        rows = self.query("""
            SELECT COUNT(*) as total,
                   SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) as active,
                   SUM(CASE WHEN active = 0 THEN 1 ELSE 0 END) as inactive,
                   SUM(credit) as total_credit
            FROM pkg_user
        """)
        return rows[0]

    def get_users_by_parent(self, parent_user_id, page=1, limit=10):
        """Get sub-users of a reseller account."""
        offset = (page - 1) * limit
        count_rows = self.query(
            'SELECT COUNT(*) as total FROM pkg_user WHERE id_user = %s AND id != %s',
            (parent_user_id, parent_user_id)
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT id, username, credit, active, creationdate, lastuse,
                       firstname, lastname, email, phone, id_plan, id_group
                FROM pkg_user WHERE id_user = %s AND id != %s
                ORDER BY id DESC LIMIT {int(limit)} OFFSET {int(offset)}""",
            (parent_user_id, parent_user_id)
        )

        return {'users': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit)}

    def is_username_taken(self, username):
        """Check if a username is already taken."""
        rows = self.query('SELECT id FROM pkg_user WHERE username = %s', (username,))
        return len(rows) > 0

    def generate_username(self):
        """Generate a unique random 5-digit username."""
        for _ in range(50):
            username = str(random.randint(10000, 99999))
            if not self.is_username_taken(username):
                return username
        raise RuntimeError('Could not generate unique username after 50 attempts')

    def generate_calling_card_pin(self):
        """Generate a unique random 6-digit calling card PIN."""
        for _ in range(50):
            pin = random.randint(100000, 999999)
            rows = self.query('SELECT id FROM pkg_user WHERE callingcard_pin = %s', (pin,))
            if not rows:
                return pin
        raise RuntimeError('Could not generate unique callingcard_pin after 50 attempts')

    def create_user(self, password, id_group=3, firstname='', lastname='',
                    email=None, email2='', phone='', city='', country='',
                    id_plan=None, credit=0):
        """Create a new MagnusBilling user. Username and PIN are auto-generated.

        Args:
            password: Plain text password (will be SHA1 hashed)
            id_group: 1=Admin, 2=Agent, 3=Client
            firstname: First name
            lastname: Last name
            email: Email address (auto-generated if not provided)
            phone: Phone number
            city: City
            country: Country
            id_plan: Plan ID (uses default if not provided)
            credit: Starting credit
        """
        hashed = hashlib.sha1(password.encode()).hexdigest()
        username = self.generate_username()
        pin = self.generate_calling_card_pin()

        insert_id = self._execute(
            """INSERT INTO pkg_user
               (id_group, username, password, callingcard_pin, firstname, lastname,
                email, email2, phone, city, country, id_plan, credit, active, typepaid,
                creditlimit, language, calllimit, sipaccountlimit, cpslimit,
                calllimit_error, restriction)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1, 0, 0, 'en', -1, -1, -1, '503', 0)""",
            (id_group, username, hashed, pin, firstname, lastname,
             email or f'{username}@magnusbilling.local', email2, phone, city, country,
             id_plan or self._default_plan_id, credit)
        )

        return self.get_user_by_id(insert_id)

    # ==================== AUTHENTICATION ====================

    def verify_password(self, username, password):
        """Verify a user's password.

        Returns:
            dict: {'valid': True, 'user': {...}} or {'valid': False, 'message': '...'}
        """
        user = self.get_user_by_username(username)
        if not user:
            return {'valid': False, 'message': 'User not found'}
        if not user['active']:
            return {'valid': False, 'message': 'Account is inactive'}

        stored = user['password']
        is_sha1 = len(stored) == 40 and all(c in '0123456789abcdefABCDEF' for c in stored)

        if is_sha1:
            input_hash = hashlib.sha1(password.encode()).hexdigest()
            is_valid = input_hash.lower() == stored.lower()
        else:
            is_valid = password == stored

        if not is_valid:
            return {'valid': False, 'message': 'Invalid password'}

        return {
            'valid': True,
            'user': {
                'id': user['id'],
                'username': user['username'],
                'id_group': user['id_group'],
                'role': self.get_role_name(user['id_group']),
                'active': user['active'],
                'credit': user['credit']
            }
        }

    @staticmethod
    def get_role_name(id_group):
        """Get role name from group ID: 1=admin, 2=agent, 3+=client."""
        return {1: 'admin', 2: 'agent'}.get(id_group, 'client')

    # ==================== CDR / CALL HISTORY ====================

    def get_call_history(self, username, page=1, limit=10, date_from=None, date_to=None, destination=None):
        """Get call history for a user."""
        user = self.get_user_by_username(username)
        if not user:
            return {'cdr': [], 'total': 0, 'page': page, 'total_pages': 0}

        where = 'c.id_user = %s'
        params = [user['id']]

        if date_from:
            where += ' AND c.starttime >= %s'
            params.append(date_from)
        if date_to:
            where += ' AND c.starttime <= %s'
            params.append(date_to)
        if destination:
            where += ' AND (c.calledstation LIKE %s OR p.destination LIKE %s)'
            params.extend([f'%{destination}%', f'%{destination}%'])

        offset = (page - 1) * limit
        count_rows = self.query(
            f'SELECT COUNT(*) as total FROM pkg_cdr c LEFT JOIN pkg_prefix p ON c.id_prefix = p.id WHERE {where}',
            params
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT c.id, c.callerid, c.calledstation, c.starttime, c.sessiontime,
                       c.real_sessiontime, c.sessionbill, c.buycost, c.uniqueid,
                       c.terminatecauseid, c.src,
                       COALESCE(p.destination, '') AS destination
                FROM pkg_cdr c LEFT JOIN pkg_prefix p ON c.id_prefix = p.id
                WHERE {where}
                ORDER BY c.starttime DESC LIMIT {int(limit)} OFFSET {int(offset)}""", params
        )

        return {'cdr': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit),
                'has_more': page * limit < total}

    def search_cdr(self, page=1, limit=10, username=None, calledstation=None,
                   callerid=None, date_from=None, date_to=None):
        """Search CDR records across all users."""
        where = '1=1'
        params = []

        if username:
            user = self.get_user_by_username(username)
            if user:
                where += ' AND c.id_user = %s'
                params.append(user['id'])
        if calledstation:
            where += ' AND c.calledstation LIKE %s'
            params.append(f'%{calledstation}%')
        if callerid:
            where += ' AND c.callerid LIKE %s'
            params.append(f'%{callerid}%')
        if date_from:
            where += ' AND c.starttime >= %s'
            params.append(date_from)
        if date_to:
            where += ' AND c.starttime <= %s'
            params.append(date_to)

        offset = (page - 1) * limit
        count_rows = self.query(
            f'SELECT COUNT(*) as total FROM pkg_cdr c WHERE {where}', params
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT c.id, c.callerid, c.calledstation, c.starttime, c.sessiontime,
                       c.sessionbill, c.buycost, c.uniqueid, c.terminatecauseid, c.src,
                       COALESCE(p.destination, '') AS destination, u.username
                FROM pkg_cdr c
                LEFT JOIN pkg_user u ON c.id_user = u.id
                LEFT JOIN pkg_prefix p ON c.id_prefix = p.id
                WHERE {where}
                ORDER BY c.starttime DESC LIMIT {int(limit)} OFFSET {int(offset)}""", params
        )

        return {'cdr': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit),
                'has_more': page * limit < total}

    def get_cdr_stats(self):
        """Get aggregate CDR statistics."""
        rows = self.query("""
            SELECT COUNT(*) as total_calls, SUM(sessiontime) as total_duration,
                   SUM(sessionbill) as total_billed,
                   COUNT(CASE WHEN DATE(starttime) = CURDATE() THEN 1 END) as today_calls,
                   SUM(CASE WHEN DATE(starttime) = CURDATE() THEN sessionbill ELSE 0 END) as today_revenue
            FROM pkg_cdr
        """)
        return rows[0]

    # ==================== ONLINE CALLS ====================

    def get_online_calls(self, username=None):
        """Get currently active calls. Optionally filter by username."""
        where = '1=1'
        params = []

        if username:
            user = self.get_user_by_username(username)
            if user:
                where += ' AND co.id_user = %s'
                params.append(user['id'])

        rows = self.query(
            f"""SELECT co.id, co.uniqueid, co.sip_account, co.canal, co.tronco,
                       co.ndiscado, co.codec, co.status, co.duration, co.from_ip,
                       co.server, u.username
                FROM pkg_call_online co
                LEFT JOIN pkg_user u ON co.id_user = u.id
                WHERE {where}
                ORDER BY co.duration DESC""", params
        )

        return {'calls': rows, 'total': len(rows)}

    def get_online_calls_for_user(self, username):
        """Get online calls for a specific user."""
        user = self.get_user_by_username(username)
        if not user:
            return {'calls': [], 'total': 0}

        rows = self.query(
            """SELECT id, uniqueid, sip_account, canal, tronco, ndiscado,
                      codec, status, duration, from_ip, server
               FROM pkg_call_online WHERE id_user = %s
               ORDER BY duration DESC""", (user['id'],)
        )

        return {'calls': rows, 'total': len(rows)}

    def get_online_calls_count(self):
        """Get total count of online calls."""
        rows = self.query('SELECT COUNT(*) as total FROM pkg_call_online')
        return rows[0]['total']

    # ==================== SIP ACCOUNTS ====================

    def get_sip_accounts(self, username):
        """Get SIP accounts for a user."""
        user = self.get_user_by_username(username)
        if not user:
            return []

        return self.query(
            """SELECT id, name, secret, host, port, callerid, context,
                      allow, status, regseconds, ipaddr, fullcontact,
                      useragent, nat, dtmfmode, dial_timeout, description
               FROM pkg_sip WHERE id_user = %s
               ORDER BY id""", (user['id'],)
        )

    def get_all_sip_accounts(self, page=1, limit=20):
        """Get all SIP accounts with pagination."""
        offset = (page - 1) * limit
        count_rows = self.query('SELECT COUNT(*) as total FROM pkg_sip')
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT s.id, s.name, s.host, s.port, s.callerid, s.status,
                       s.regseconds, s.ipaddr, s.useragent, s.description,
                       u.username, u.credit, u.active as user_active
                FROM pkg_sip s LEFT JOIN pkg_user u ON s.id_user = u.id
                ORDER BY s.id DESC LIMIT {int(limit)} OFFSET {int(offset)}"""
        )

        return {'sips': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit)}

    def update_caller_id(self, sip_id, caller_id):
        """Update caller ID for a SIP account."""
        self.query('UPDATE pkg_sip SET callerid = %s WHERE id = %s', (caller_id, sip_id))

    def create_sip_account(self, user_id, sip_name, sip_secret):
        """Create a new SIP account for a user."""
        insert_id = self._execute(
            """INSERT INTO pkg_sip
               (id_user, name, secret, host, allow, context, nat, dtmfmode, port, type, disallow, qualify, status)
               VALUES (%s, %s, %s, 'dynamic', 'g729,ulaw,alaw,gsm', 'billing', 'force_rport,comedia', 'RFC2833', 5060, 'friend', 'all', 'yes', 1)""",
            (user_id, sip_name, sip_secret)
        )
        return {'id': insert_id, 'name': sip_name, 'secret': sip_secret}

    # ==================== DIDs ====================

    def get_user_dids(self, username):
        """Get DIDs assigned to a user."""
        user = self.get_user_by_username(username)
        if not user:
            return []

        return self.query(
            """SELECT id, did, callerid, creationdate, startingdate,
                      expirationdate, activated, description, country,
                      fixrate, billingtype, connection_charge
               FROM pkg_did WHERE id_user = %s
               ORDER BY creationdate DESC""", (user['id'],)
        )

    def get_available_dids(self, page=1, limit=10, country=None):
        """Browse available (unassigned) DIDs."""
        where = '(id_user IS NULL OR id_user = 0) AND activated = 1 AND reserved = 0'
        params = []

        if country:
            where += ' AND country LIKE %s'
            params.append(f'%{country}%')

        offset = (page - 1) * limit
        count_rows = self.query(
            f'SELECT COUNT(*) as total FROM pkg_did WHERE {where}', params
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT id, did, callerid, country, fixrate, connection_charge,
                       selling_rate_1, description, creationdate
                FROM pkg_did WHERE {where}
                ORDER BY country, did LIMIT {int(limit)} OFFSET {int(offset)}""", params
        )

        return {'dids': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit),
                'has_more': page * limit < total}

    def get_all_dids(self, page=1, limit=20):
        """Get all DIDs with pagination."""
        offset = (page - 1) * limit
        count_rows = self.query('SELECT COUNT(*) as total FROM pkg_did')
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT d.id, d.did, d.callerid, d.country, d.activated, d.reserved,
                       d.fixrate, d.creationdate, d.expirationdate, d.description,
                       u.username
                FROM pkg_did d LEFT JOIN pkg_user u ON d.id_user = u.id
                ORDER BY d.id DESC LIMIT {int(limit)} OFFSET {int(offset)}"""
        )

        return {'dids': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit)}

    # ==================== PLANS ====================

    def get_user_plan(self, username):
        """Get the plan assigned to a user."""
        user = self.get_user_by_username(username)
        if not user or not user.get('id_plan'):
            return None

        rows = self.query(
            """SELECT id, name, lcrtype, creationdate, signup, ini_credit, techprefix
               FROM pkg_plan WHERE id = %s""", (user['id_plan'],)
        )
        return rows[0] if rows else None

    def get_all_plans(self):
        """Get all plans with user counts."""
        return self.query(
            """SELECT p.id, p.name, p.lcrtype, p.creationdate, p.signup, p.ini_credit,
                      COUNT(u.id) as user_count
               FROM pkg_plan p LEFT JOIN pkg_user u ON u.id_plan = p.id
               GROUP BY p.id ORDER BY p.name"""
        )

    # ==================== RATES ====================

    def get_rates_for_plan(self, plan_id, page=1, limit=10, search=None):
        """Get calling rates for a plan."""
        where = 'r.id_plan = %s AND r.status = 1'
        params = [plan_id]

        if search:
            where += ' AND (p.destination LIKE %s OR p.prefix LIKE %s)'
            params.extend([f'%{search}%', f'%{search}%'])

        offset = (page - 1) * limit
        count_rows = self.query(
            f"""SELECT COUNT(*) as total FROM pkg_rate r
                LEFT JOIN pkg_prefix p ON r.id_prefix = p.id WHERE {where}""", params
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT r.id, r.rateinitial, r.initblock, r.billingblock,
                       r.connectcharge, r.disconnectcharge, r.minimal_time_charge,
                       p.prefix, p.destination
                FROM pkg_rate r LEFT JOIN pkg_prefix p ON r.id_prefix = p.id
                WHERE {where}
                ORDER BY p.destination ASC LIMIT {int(limit)} OFFSET {int(offset)}""", params
        )

        return {'rates': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit),
                'has_more': page * limit < total}

    def get_user_rates(self, username, page=1, limit=10, search=None):
        """Get calling rates for a user (based on their plan)."""
        user = self.get_user_by_username(username)
        if not user or not user.get('id_plan'):
            return {'rates': [], 'total': 0, 'page': page, 'total_pages': 0}
        return self.get_rates_for_plan(user['id_plan'], page, limit, search)

    # ==================== REFILLS / TOP-UPS ====================

    def get_refills(self, username, page=1, limit=10):
        """Get refill/top-up history for a user."""
        user = self.get_user_by_username(username)
        if not user:
            return {'refills': [], 'total': 0, 'page': page, 'total_pages': 0}

        offset = (page - 1) * limit
        count_rows = self.query(
            'SELECT COUNT(*) as total FROM pkg_refill WHERE id_user = %s', (user['id'],)
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT id, credit, date, description, refill_type, payment
                FROM pkg_refill WHERE id_user = %s
                ORDER BY date DESC LIMIT {int(limit)} OFFSET {int(offset)}""", (user['id'],)
        )

        return {'refills': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit),
                'has_more': page * limit < total}

    def get_all_refills(self, page=1, limit=20, username=None, date_from=None, date_to=None):
        """Get all refill records with optional filters."""
        where = '1=1'
        params = []

        if username:
            user = self.get_user_by_username(username)
            if user:
                where += ' AND r.id_user = %s'
                params.append(user['id'])
        if date_from:
            where += ' AND r.date >= %s'
            params.append(date_from)
        if date_to:
            where += ' AND r.date <= %s'
            params.append(date_to)

        offset = (page - 1) * limit
        count_rows = self.query(
            f'SELECT COUNT(*) as total FROM pkg_refill r WHERE {where}', params
        )
        total = count_rows[0]['total']

        rows = self.query(
            f"""SELECT r.id, r.credit, r.date, r.description, r.refill_type, r.payment,
                       u.username
                FROM pkg_refill r LEFT JOIN pkg_user u ON r.id_user = u.id
                WHERE {where}
                ORDER BY r.date DESC LIMIT {int(limit)} OFFSET {int(offset)}""", params
        )

        return {'refills': rows, 'total': total, 'page': page, 'total_pages': math.ceil(total / limit)}

    # ==================== TRUNKS ====================

    def get_trunks(self):
        """Get all VoIP trunks."""
        return self.query(
            """SELECT t.id, t.trunkcode, t.host, t.providertech, t.providerip,
                      t.status, t.creationdate, t.removeprefix, t.trunkprefix,
                      t.call_answered, t.call_total, t.maxuse, t.inuse,
                      p.provider_name
               FROM pkg_trunk t LEFT JOIN pkg_provider p ON t.id_provider = p.id
               ORDER BY t.id"""
        )

    def get_trunk_errors(self, page=1, limit=20):
        """Get trunk error logs."""
        offset = (page - 1) * limit
        return self.query(
            f"""SELECT te.*, t.trunkcode
                FROM pkg_trunk_error te LEFT JOIN pkg_trunk t ON te.id_trunk = t.id
                ORDER BY te.id DESC LIMIT {int(limit)} OFFSET {int(offset)}"""
        )

    # ==================== SYSTEM STATS ====================

    def get_daily_stats(self, days=7):
        """Get daily call statistics."""
        return self.query(
            """SELECT day, sessiontime, aloc_all_calls, nbcall, buycost, sessionbill,
                      nbcall_fail, lucro
               FROM pkg_cdr_summary_day ORDER BY day DESC LIMIT %s""", (days,)
        )

    def get_monthly_stats(self, months=6):
        """Get monthly call statistics."""
        return self.query(
            """SELECT month, sessiontime, aloc_all_calls, nbcall, buycost, sessionbill,
                      nbcall_fail, lucro
               FROM pkg_cdr_summary_month ORDER BY month DESC LIMIT %s""", (months,)
        )

    def get_system_overview(self):
        """Get full system overview in one call."""
        user_stats = self.query(
            """SELECT COUNT(*) as total_users,
                      SUM(CASE WHEN active=1 THEN 1 ELSE 0 END) as active_users,
                      SUM(credit) as total_credit
               FROM pkg_user"""
        )
        online_calls = self.query('SELECT COUNT(*) as total FROM pkg_call_online')
        today_cdr = self.query(
            """SELECT COUNT(*) as calls, COALESCE(SUM(sessionbill),0) as revenue,
                      COALESCE(SUM(sessiontime),0) as minutes
               FROM pkg_cdr WHERE DATE(starttime) = CURDATE()"""
        )
        total_dids = self.query('SELECT COUNT(*) as total FROM pkg_did')
        active_trunks = self.query('SELECT COUNT(*) as total FROM pkg_trunk WHERE status = 1')

        return {
            'users': user_stats[0],
            'online_calls': online_calls[0]['total'],
            'today': today_cdr[0],
            'total_dids': total_dids[0]['total'],
            'active_trunks': active_trunks[0]['total']
        }

    # ==================== PAYMENT METHODS ====================

    def get_active_payment_methods(self):
        """Get active payment methods."""
        return self.query(
            """SELECT id, payment_method, active, show_name, country, min, max
               FROM pkg_method_pay WHERE active = 1"""
        )
