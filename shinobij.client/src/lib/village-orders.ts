import type { NoticePost } from "../types/clan";
import { normalizeNoticePosts } from "./clan-notices";

export type OrderAction = "post" | "pin" | "delete";
export type OrderChange = Pick<NoticePost, "id"> & Partial<NoticePost>;

/** Keep the same order ID when the server may already have published this draft. */
export function orderForRetry(previous: NoticePost | null, draft: NoticePost): NoticePost {
    return previous && previous.type === draft.type && previous.title === draft.title && previous.body === draft.body
        && previous.author === draft.author && previous.sector === draft.sector ? previous : draft;
}

export function confirmedVillageOrders(action: OrderAction, order: OrderChange, data: unknown): NoticePost[] | null {
    const result = data as { ok?: boolean; noticePosts?: Partial<NoticePost>[] } | null;
    const posts = result?.noticePosts;
    if (result?.ok !== true || !Array.isArray(posts) || posts.length > 60
        || !posts.every(post => typeof post?.id === "string" && post.id
            && (typeof post.title === "string" || typeof post.body === "string"))) return null;
    const rows = normalizeNoticePosts(posts, [], 60);
    if (rows.length !== posts.length || new Set(rows.map(row => row.id)).size !== rows.length) return null;
    const saved = posts.find(post => post.id === order.id);
    if (action === "delete") return saved ? null : rows;
    if (!saved) return null;
    if (action === "pin") return typeof order.pinned === "boolean" && saved.pinned === order.pinned ? rows : null;
    return saved.type === order.type && typeof saved.author === "string" && saved.author.toLowerCase() === order.author?.toLowerCase() ? rows : null;
}
