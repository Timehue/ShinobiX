/*
 * UserHub — the "all users" directory screen.
 *
 * Merges the local PlayerRoster with the live ServerPlayerSummary list
 * from the server, dedupes by lowercased name, and renders one row per
 * known player. Online players appear first, then by most-recently-seen.
 * Clicking a row routes the caller (App.tsx) to UserView for that name.
 *
 * Pure leaf component — only React state, only the supplied props. Zero
 * App.tsx helper dependencies. Extracted from App.tsx to shrink the
 * monolith and re-enable React Fast Refresh on this screen.
 */

import { GameLettering } from "../components/GameLettering";
import { PlayerTitle } from "../components/PlayerTitle";
import { AvatarBannerFrame } from "../components/AvatarBannerFrame";
import { SmallPortrait } from "../components/SmallPortrait";
import { sharedAvatarFor } from "../lib/shared-avatar";
import { useState, useEffect, useMemo, useRef, type FormEvent } from "react";
import { usePlayerBlocks } from "../lib/use-player-blocks";
import { requestFullRoster } from "../lib/roster-delta";
import "../styles/profile-skin.css";
import type { PlayerRecord, ServerPlayerSummary } from "../types/character";
import { playerSlug } from "../lib/utils";
import { addFriend, follow, refreshSocialLists, removeFriend, subscribeFollowing, subscribeFriends, unfollow, type ListStatus } from "../lib/friends";
import { isNpcVillage } from "../../../shared/npc-village";

type UserHubTab = 'all' | 'following' | 'friends' | 'blocked';
type HubPlayer = {
    name: string;
    accountName?: string;
    level: number;
    village: string;
    online: boolean;
    lastSeenAt: number;
    avatar?: string;
    avatarBanner?: string;
    titleStyle?: string;
    titleIcon?: string;
    rank?: string;
    title?: string;
    detailsKnown?: boolean;
};

export function UserHub({
    currentName,
    allServerPlayers,
    playerRoster,
    sharedImages,
    onSelect,
    onBack,
}: {
    currentName: string;
    allServerPlayers: ServerPlayerSummary[];
    playerRoster: PlayerRecord[];
    sharedImages: Record<string, string>;
    onSelect: (name: string) => void;
    onBack: () => void;
}) {
    const [search, setSearch] = useState("");
    const [tab, setTab] = useState<UserHubTab>('all');
    const [following, setFollowing] = useState<string[]>([]);
    const [friends, setFriends] = useState<string[]>([]);
    const [friendStatus, setFriendStatus] = useState<ListStatus>('loading');
    const [followStatus, setFollowStatus] = useState<ListStatus>('loading');
    const { blocked, blockStatus, retryBlocks, updateBlock } = usePlayerBlocks();
    const [friendName, setFriendName] = useState("");
    const [blockName, setBlockName] = useState("");
    const [listBusy, setListBusy] = useState(false);
    const followInFlight = useRef(false);
    const [listNotice, setListNotice] = useState<{ tab: UserHubTab; tone: 'success' | 'error'; text: string } | null>(null);

    // Lists every account, not just those active this week (lib/roster-delta.ts).
    useEffect(requestFullRoster, []);
    useEffect(() => subscribeFollowing(currentName, setFollowing, setFollowStatus), [currentName]);
    useEffect(() => subscribeFriends(currentName, setFriends, setFriendStatus), [currentName]);

    const followed = useMemo(() => new Set(following.map(playerSlug)), [following]);
    const isFollowed = (name: string) => followed.has(playerSlug(name));

    async function toggleFollow(name: string) {
        if (followInFlight.current) return;
        followInFlight.current = true;
        setListBusy(true);
        setListNotice(null);
        try {
            if (isFollowed(name)) await unfollow(currentName, name);
            else await follow(currentName, name);
        } catch (cause) {
            setListNotice({ tab, tone: 'error', text: cause instanceof Error ? cause.message : 'Could not update Following. Try again.' });
        } finally {
            followInFlight.current = false;
            setListBusy(false);
        }
    }

    function selectTab(next: UserHubTab) {
        setTab(next);
        setListNotice(null);
    }

    async function setPlayerBlocked(target: string, value: boolean): Promise<void> {
        const cleanTarget = target.trim();
        if (!cleanTarget || listBusy) return;
        setListBusy(true);
        setListNotice(null);
        try {
            await updateBlock({ target: cleanTarget, blocked: value });
            if (value) setBlockName("");
            setListNotice({ tab, tone: 'success', text: value ? `${cleanTarget} is now blocked.` : `${cleanTarget} was unblocked.` });
        } catch (cause) {
            setListNotice({ tab, tone: 'error', text: cause instanceof Error ? cause.message : 'Could not update your blocked list.' });
        } finally {
            setListBusy(false);
        }
    }

    async function submitListEntry(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        if (listBusy) return;
        const target = (tab === 'friends' ? friendName : blockName).trim();
        if (!target) return;

        if (tab === 'blocked') {
            await setPlayerBlocked(target, true);
            return;
        }
        if (tab !== 'friends') return;

        setListBusy(true);
        setListNotice(null);
        try {
            await addFriend(currentName, target);
            setFriendName("");
            setListNotice({ tab, tone: 'success', text: `${target} was added to Friends.` });
        } catch (cause) {
            setListNotice({ tab, tone: 'error', text: cause instanceof Error ? cause.message : 'Could not update your friends list.' });
        } finally {
            setListBusy(false);
        }
    }

    async function deleteFriend(target: string): Promise<void> {
        if (listBusy) return;
        setListBusy(true);
        setListNotice(null);
        try {
            await removeFriend(currentName, target);
            setListNotice({ tab, tone: 'success', text: `${target} was removed from Friends.` });
        } catch (cause) {
            setListNotice({ tab, tone: 'error', text: cause instanceof Error ? cause.message : 'Could not update your friends list.' });
        } finally {
            setListBusy(false);
        }
    }

    // Merge roster + server list so we have avatars for as many players as possible.
    // Reads only the two lists and currentName, so typing in the search box or
    // switching tabs reuses the merged, sorted directory. Nothing below mutates
    // it: candidates is a copy, and the filters build new arrays.
    const merged = useMemo(() => {
        const byName = new Map<string, HubPlayer>();
        for (const p of playerRoster) {
            byName.set(playerSlug(p.name), {
                name: p.name,
                accountName: p.character.accountName,
                level: p.level ?? p.character.level,
                village: p.village || p.character.village,
                online: false,
                lastSeenAt: p.lastSeenAt ?? 0,
                avatar: p.character.avatarImage,
                rank: p.character.rankTitle,
                title: p.character.customTitle,
                avatarBanner: p.character.avatarBanner,
                titleStyle: p.character.customTitleStyle,
                titleIcon: p.character.customTitleIcon,
                detailsKnown: true,
            });
        }
        for (const s of allServerPlayers) {
            const key = playerSlug(s.name);
            const prior = byName.get(key);
            byName.set(key, {
                name: s.name,
                accountName: s.character?.accountName || prior?.accountName,
                level: s.level ?? prior?.level ?? 1,
                village: s.village || prior?.village || "",
                online: s.online,
                lastSeenAt: s.lastSeenAt ?? prior?.lastSeenAt ?? 0,
                avatar: s.character?.avatarImage ?? prior?.avatar,
                rank: s.character?.rankTitle ?? prior?.rank,
                title: s.character?.customTitle ?? prior?.title,
                avatarBanner: s.character?.avatarBanner ?? prior?.avatarBanner,
                titleStyle: s.character?.customTitleStyle ?? prior?.titleStyle,
                titleIcon: s.character?.customTitleIcon ?? prior?.titleIcon,
                detailsKnown: true,
            });
        }
        const players = [...byName.values()]
            .filter(p => playerSlug(p.name) !== playerSlug(currentName))
            // Hide admin accounts — they aren't player-facing characters.
            .filter(p => (p.rank ?? "").toLowerCase() !== "admin")
            // Hide entries whose name is a clan slug (e.g. "Clan-Meow") —
            // these get registered as accounts but shouldn't appear in
            // the player directory.
            .filter(p => !/^clan[-\s]/i.test(p.name.trim()));

        // Sort offline group by most-recently-seen; online ones grouped first via render below.
        players.sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0));
        return players;
    }, [playerRoster, allServerPlayers, currentName]);

    const selectedList = tab === 'following' ? following : tab === 'friends' ? friends : tab === 'blocked' ? blocked : null;
    // Keep saved players manageable even when they leave the public roster.
    const listStatus = tab === 'following' ? followStatus : tab === 'friends' ? friendStatus : tab === 'blocked' ? blockStatus : 'ready';
    const selected = selectedList && new Set(selectedList.map(playerSlug));
    const candidates = merged.filter(player => !selected || selected.has(playerSlug(player.name)));
    if (selectedList) {
        const visible = new Set(candidates.map(player => playerSlug(player.name)));
        for (const name of selectedList) {
            const id = playerSlug(name);
            if (id && id !== playerSlug(currentName) && !visible.has(id)) {
                visible.add(id);
                candidates.push({ name, level: 1, village: '', online: false, lastSeenAt: 0, detailsKnown: false });
            }
        }
    }

    const q = search.trim().toLowerCase();
    const filtered = q ? candidates.filter(p => p.name.toLowerCase().includes(q) || p.accountName?.toLowerCase().includes(q)) : candidates;

    // Split into online + offline so we can render section headers.
    // Cleaner than a flat list — players know at a glance who's actually around.
    const online = filtered.filter(p => p.online);
    const offline = filtered.filter(p => !p.online);

    function timeAgo(ts: number) {
        if (!ts) return "unknown";
        const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
        if (diffSec < 60)     return `${diffSec}s ago`;
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60)     return `${diffMin}m ago`;
        const diffHr  = Math.floor(diffMin / 60);
        if (diffHr  < 24)     return `${diffHr}h ago`;
        const diffDay = Math.floor(diffHr / 24);
        return `${diffDay}d ago`;
    }

    return (
        <div className="card user-hub-screen">
            <header className="user-hub-header menu-painting">
                <button className="back-btn" onClick={onBack}>Back</button>
                <div>
                    <h2><GameLettering text="Users" /></h2>
                    <p className="hint">Find a shinobi and open their profile. Online players appear first.</p>
                </div>
            </header>

            <input
                type="text"
                className="user-hub-search"
                aria-label="Search players by name"
                placeholder="Search by name…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />

            <div className="user-hub-tabs" role="group" aria-label="Player lists">
                <button className={`user-hub-tab${tab === 'all' ? ' active' : ''}`} aria-pressed={tab === 'all'} onClick={() => selectTab('all')}>All</button>
                <button className={`user-hub-tab${tab === 'following' ? ' active' : ''}`} aria-pressed={tab === 'following'} onClick={() => selectTab('following')}>
                    ★ Following{following.length ? ` (${following.length})` : ''}
                </button>
                <button className={`user-hub-tab${tab === 'friends' ? ' active' : ''}`} aria-pressed={tab === 'friends'} onClick={() => selectTab('friends')}>
                    ♥ Friends{friends.length ? ` (${friends.length})` : ''}
                </button>
                <button className={`user-hub-tab${tab === 'blocked' ? ' active blocked' : ''}`} aria-pressed={tab === 'blocked'} onClick={() => selectTab('blocked')}>
                    ⊘ Blocked{blocked.length ? ` (${blocked.length})` : ''}
                </button>
            </div>

            {(tab === 'friends' || tab === 'blocked') && (
                <form className={`user-hub-list-manager ${tab}`} onSubmit={(event) => void submitListEntry(event)}>
                    <label htmlFor={`user-hub-${tab}-name`}>
                        {tab === 'friends' ? 'Add a friend by player name' : 'Block a player by name'}
                    </label>
                    <div className="user-hub-list-manager-row">
                        <input
                            id={`user-hub-${tab}-name`}
                            type="text"
                            disabled={listBusy}
                            value={tab === 'friends' ? friendName : blockName}
                            onChange={(event) => tab === 'friends' ? setFriendName(event.target.value) : setBlockName(event.target.value)}
                            placeholder="Enter exact player name…"
                            autoComplete="off"
                            maxLength={40}
                        />
                        <button type="submit" disabled={listBusy || !(tab === 'friends' ? friendName : blockName).trim()}>
                            {listBusy ? 'Saving…' : tab === 'friends' ? 'Add friend' : 'Block player'}
                        </button>
                    </div>
                </form>
            )}
            {listNotice?.tab === tab && <p className={`user-hub-list-notice ${listNotice.tone}`} role="status">{listNotice.text}</p>}

            {listStatus === 'failed' && tab !== 'blocked' && <p role="alert" className="hint">
                Could not refresh {tab === 'friends' ? 'Friends' : 'Following'}. <button disabled={listBusy}
                    onClick={() => { setListNotice(null); void refreshSocialLists(); }}>Retry social lists</button>
            </p>}
            {tab === 'blocked' && blockStatus === 'failed' && <p role="alert" className="hint">
                Could not refresh blocked players. <button disabled={listBusy} onClick={() => { setListNotice(null); retryBlocks(); }}>Retry block list</button>
            </p>}
            {listStatus === 'loading' && <p role="status" className="hint">Checking {tab === 'blocked' ? 'blocked players' : tab === 'friends' ? 'Friends' : 'Following'}…</p>}
            {filtered.length === 0 && listStatus !== 'ready' ? null : filtered.length === 0 ? (
                <p className="hint">{
                    search.trim() ? 'No matching players found.'
                        : tab === 'following' ? "You're not following anyone yet. Open a profile to follow them."
                            : tab === 'friends' ? 'Your Friends list is empty. Add someone by player name above.'
                                : tab === 'blocked' ? 'You have not blocked anyone.'
                                    : 'No users found.'
                }</p>
            ) : (
                <>
                    {online.length > 0 && (
                        <>
                            <div className="user-hub-section-header user-hub-section-online">
                                <span className="user-hub-section-label">Online Now</span>
                                <span className="user-hub-section-count">{online.length}</span>
                            </div>
                            <div className="user-hub-list">
                                {online.map(p => <UserHubRow key={p.name} p={p} sharedImages={sharedImages} timeAgo={timeAgo} onSelect={onSelect} tab={tab} isFollowed={isFollowed(p.name)} onToggleFollow={toggleFollow} listBusy={listBusy} onRemoveFriend={deleteFriend} onUnblock={setPlayerBlocked} />)}
                            </div>
                        </>
                    )}

                    {offline.length > 0 && (
                        <>
                            <div className="user-hub-section-header user-hub-section-offline">
                                <span className="user-hub-section-label">Offline</span>
                                <span className="user-hub-section-count">{offline.length}</span>
                            </div>
                            <div className="user-hub-list">
                                {offline.map(p => <UserHubRow key={p.name} p={p} sharedImages={sharedImages} timeAgo={timeAgo} onSelect={onSelect} tab={tab} isFollowed={isFollowed(p.name)} onToggleFollow={toggleFollow} listBusy={listBusy} onRemoveFriend={deleteFriend} onUnblock={setPlayerBlocked} />)}
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    );
}

// Row renderer extracted so the online/offline sections share the same
// markup without duplication.
function UserHubRow({ p, sharedImages, timeAgo, onSelect, tab, isFollowed, onToggleFollow, listBusy, onRemoveFriend, onUnblock }: {
    p: HubPlayer;
    sharedImages: Record<string, string>;
    timeAgo: (ts: number) => string;
    onSelect: (name: string) => void;
    tab: UserHubTab;
    isFollowed: boolean;
    onToggleFollow: (name: string) => void;
    listBusy: boolean;
    onRemoveFriend: (name: string) => Promise<void>;
    onUnblock: (name: string, value: boolean) => Promise<void>;
}) {
    const sharedAvatar = sharedAvatarFor(sharedImages, p.name);
    const avatar = sharedAvatar || p.avatar || "";
    return (
        <div className={`user-hub-row${p.online ? " online" : ""}`}>
            <div className="user-hub-open" role="button" tabIndex={0}
                onClick={() => onSelect(p.name)}
                onKeyDown={(event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    onSelect(p.name);
                }}>
                <AvatarBannerFrame id={p.avatarBanner}>
                    <div className="user-hub-avatar">
                        <SmallPortrait src={avatar} name={p.name} />
                    </div>
                </AvatarBannerFrame>
                <div className="user-hub-meta">
                    <div className="user-hub-name">
                        <strong>{p.accountName || p.name}</strong>
                        <PlayerTitle title={p.title} styleId={p.titleStyle} icon={p.titleIcon} />
                    </div>
                    <div className="user-hub-sub">
                        {p.detailsKnown === false
                            ? 'Saved player · profile details unavailable'
                            : `Lv ${p.level} · ${p.rank || "Shinobi"} · ${p.village || "Unknown Village"}`}
                    </div>
                </div>
                <div className="user-hub-status">
                    <span className={`user-hub-dot ${p.online ? "online" : "offline"}`} />
                    <small>{p.online ? "Online" : timeAgo(p.lastSeenAt)}</small>
                </div>
            </div>
            {tab === 'friends' ? (
                <button
                    type="button"
                    className="user-hub-list-action remove"
                    disabled={listBusy}
                    onClick={() => void onRemoveFriend(p.name)}
                >Remove</button>
            ) : tab === 'blocked' ? (
                <button
                    type="button"
                    className="user-hub-list-action unblock"
                    disabled={listBusy}
                    onClick={() => void onUnblock(p.name, false)}
                >Unblock</button>
            ) : isNpcVillage(p.village) && !isFollowed ? null : (
                // Cinderhold shinobi cannot be followed (UserView says so); no star to press.
                <button
                    type="button"
                    className={`user-hub-follow-star${isFollowed ? " following" : ""}`}
                    aria-label={isFollowed ? "Unfollow" : "Follow"}
                    title={isFollowed ? "Unfollow" : "Follow"}
                    disabled={listBusy}
                    onClick={() => onToggleFollow(p.name)}
                >{isFollowed ? "★" : "☆"}</button>
            )}
        </div>
    );
}
