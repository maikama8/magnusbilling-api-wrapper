from .client import MagnusDB
from .exceptions import MagnusDBError, ConnectionError, NotConnectedError, SSHTunnelError

__all__ = ['MagnusDB', 'MagnusDBError', 'ConnectionError', 'NotConnectedError', 'SSHTunnelError']
__version__ = '1.0.0'
