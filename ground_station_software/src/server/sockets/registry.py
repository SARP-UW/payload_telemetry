"""
Connection registry: keeps track of all connected browsers and sends data to them.

Each browser gets its own asyncio.Queue, which is filled by the server and emptied by the browser's websocket handler.

when a queue is full, the oldest message is dropped so a slow client can't stall the rest.
"""
import asyncio

QUEUE_MAXSIZE = 64  # per-client buffer. when full, the oldest message is dropped


class ConnectionRegistry:
    """
    Manage the set of connected browser mailboxes. Each browser that connects gets a queue (up to 64 messages).
    When a telemetry packet arrives, it goes to all queues at once.
    """

    # initialize the registry with a max queue size (64)
    def __init__(self, maxsize: int = QUEUE_MAXSIZE):
        self._maxsize = maxsize
        self._queues: set[asyncio.Queue] = set()

    # A browser connects, create and add its queue to the registry.
    def register(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=self._maxsize)
        self._queues.add(q)
        return q

    # browser disconnects, remove its queue from the registry.
    # telemetry messages wont be sent to it anymore.
    def unregister(self, q: asyncio.Queue) -> None:
        self._queues.discard(q)

    # Send one telemetry message to every connected browser's queue.
    # never waits or blocks. If a queue is full, drop that queue's oldest message to make room.
    def broadcast(self, msg: dict) -> None:
        for q in list(self._queues):
            if q.full():
                q.get_nowait()  # drop this client's oldest message
            q.put_nowait(msg)

    # return the number of connected browsers
    def __len__(self) -> int:
        return len(self._queues)
