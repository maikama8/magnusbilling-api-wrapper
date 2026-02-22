"""
ConnectionManager - MySQL connection with optional SSH tunnel via paramiko.
"""

import os
import socket
import threading
import pymysql
from pymysql.cursors import DictCursor
from .exceptions import ConnectionError, NotConnectedError, SSHTunnelError


class ConnectionManager:
    def __init__(self, config):
        self._config = config
        self._connection = None
        self._ssh_client = None
        self._tunnel_server = None
        self._tunnel_port = None

    def connect(self):
        ssh = self._config.get('ssh')
        needs_tunnel = bool(ssh and ssh.get('username'))

        if needs_tunnel:
            self._create_ssh_tunnel()

        db = self._config['db']
        host = '127.0.0.1' if needs_tunnel else db.get('host', '127.0.0.1')
        port = self._tunnel_port if needs_tunnel else db.get('port', 3306)

        try:
            self._connection = pymysql.connect(
                host=host,
                port=port,
                user=db['user'],
                password=db['password'],
                database=db.get('database', 'mbilling'),
                cursorclass=DictCursor,
                autocommit=True,
                connect_timeout=10,
                charset='utf8mb4'
            )
        except Exception as e:
            raise ConnectionError(f'Failed to connect to MySQL: {e}') from e

    def _create_ssh_tunnel(self):
        try:
            import paramiko
        except ImportError:
            raise SSHTunnelError(
                'SSH tunneling requires paramiko. Install with: pip install magnusbilling[ssh]'
            )

        ssh = self._config['ssh']
        self._ssh_client = paramiko.SSHClient()
        self._ssh_client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

        connect_kwargs = {
            'hostname': ssh['host'],
            'port': ssh.get('port', 22),
            'username': ssh['username'],
            'timeout': 10,
        }
        if 'password' in ssh and ssh['password']:
            connect_kwargs['password'] = ssh['password']
        if 'private_key' in ssh and ssh['private_key']:
            connect_kwargs['pkey'] = paramiko.RSAKey.from_private_key_file(ssh['private_key'])

        try:
            self._ssh_client.connect(**connect_kwargs)
        except Exception as e:
            raise SSHTunnelError(f'Failed to establish SSH connection: {e}') from e

        # Create local TCP proxy server that forwards through SSH
        transport = self._ssh_client.get_transport()
        remote_port = self._config['db'].get('port', 3306)

        self._tunnel_server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._tunnel_server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._tunnel_server.bind(('127.0.0.1', 0))
        self._tunnel_server.listen(5)
        self._tunnel_port = self._tunnel_server.getsockname()[1]

        def _accept_connections():
            while True:
                try:
                    client_sock, _ = self._tunnel_server.accept()
                except OSError:
                    break
                try:
                    channel = transport.open_channel(
                        'direct-tcpip',
                        ('127.0.0.1', remote_port),
                        client_sock.getpeername()
                    )
                except Exception:
                    client_sock.close()
                    continue

                def _forward(src, dst):
                    try:
                        while True:
                            data = src.recv(4096)
                            if not data:
                                break
                            dst.sendall(data)
                    except Exception:
                        pass
                    finally:
                        src.close()
                        dst.close()

                threading.Thread(target=_forward, args=(client_sock, channel), daemon=True).start()
                threading.Thread(target=_forward, args=(channel, client_sock), daemon=True).start()

        self._tunnel_thread = threading.Thread(target=_accept_connections, daemon=True)
        self._tunnel_thread.start()

    def query(self, sql, params=None):
        if not self._connection:
            raise NotConnectedError('Not connected. Call connect() first.')
        try:
            self._connection.ping(reconnect=True)
            with self._connection.cursor() as cursor:
                cursor.execute(sql, params or ())
                return cursor.fetchall()
        except pymysql.OperationalError:
            # Reconnect on lost connection
            self._connection.ping(reconnect=True)
            with self._connection.cursor() as cursor:
                cursor.execute(sql, params or ())
                return cursor.fetchall()

    def execute(self, sql, params=None):
        """Execute a write query, return lastrowid."""
        if not self._connection:
            raise NotConnectedError('Not connected. Call connect() first.')
        self._connection.ping(reconnect=True)
        with self._connection.cursor() as cursor:
            cursor.execute(sql, params or ())
            return cursor.lastrowid

    def close(self):
        if self._connection:
            self._connection.close()
            self._connection = None
        if self._tunnel_server:
            self._tunnel_server.close()
            self._tunnel_server = None
        if self._ssh_client:
            self._ssh_client.close()
            self._ssh_client = None
