class MagnusDBError(Exception):
    """Base exception for magnusbilling."""


class ConnectionError(MagnusDBError):
    """Failed to connect to MySQL or establish SSH tunnel."""


class NotConnectedError(MagnusDBError):
    """Operation attempted before calling connect()."""


class SSHTunnelError(MagnusDBError):
    """SSH tunnel could not be established."""
