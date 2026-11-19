from chatkit.store import Store, NotFoundError
from chatkit.types import AssistantMessageItem, Page, ThreadItem, ThreadMetadata, UserMessageItem


class WorkspaceStore(Store[dict]):
    """A per-request projection of the authorized workspace ledger."""

    def generate_thread_id(self, context):
        return context["turn"]["run"]

    def generate_item_id(self, item_type, thread, context):
        if item_type == "message":
            return context["turn"]["run"] + ":user"
        return super().generate_item_id(item_type, thread, context)

    async def load_threads(self, limit, after, order, context):
        rows = sorted(context["threads"], key=lambda t: (t["created_at"], t["id"]), reverse=order == "desc")
        start = 0
        if after:
            ids = [t["id"] for t in rows]
            if after not in ids:
                raise NotFoundError("Chat page unavailable")
            start = ids.index(after) + 1
        data = [ThreadMetadata.model_validate(row) for row in rows[start:start + limit]]
        more = start + len(data) < len(rows)
        return Page(data=data, has_more=more, after=data[-1].id if more else None)

    async def load_thread(self, thread_id, context):
        row = context["thread"]
        if not row or row["id"] != thread_id:
            raise NotFoundError("Chat unavailable")
        return ThreadMetadata.model_validate(row)

    async def load_thread_items(self, thread_id, after, limit, order, context):
        await self.load_thread(thread_id, context)
        return Page[ThreadItem].model_validate(context["thread"]["items"])

    async def save_thread(self, thread, context):
        # The first admitted run creates the durable thread in Coach House.
        if thread.id != context["turn"]["run"] or context["turn"]["root"] is not None:
            raise ValueError("Unexpected thread creation")

    async def add_thread_item(self, thread_id, item, context):
        # Admission writes the prompt and settlement writes the final answer.
        turn = context["turn"]
        if thread_id != (turn["root"] or turn["run"]):
            raise ValueError("Unexpected thread")
        if isinstance(item, UserMessageItem) and item.id == turn["run"] + ":user":
            return
        if isinstance(item, AssistantMessageItem) and item.id == turn["run"] + ":assistant" and context.get("settled"):
            return
        raise ValueError("Unexpected item")

    async def unsupported(self, *args, **kwargs):
        raise NotImplementedError("Operation unavailable")

    load_item = save_item = delete_thread = delete_thread_item = unsupported
    load_attachment = save_attachment = delete_attachment = unsupported
