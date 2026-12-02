import { DISCORD_INVITE_URL } from "../constants/game";
import "./LaunchNotice.css";

/*
 * The pre-launch notice in the game menu: the server will be reset before the
 * official launch. Shown above Hide Menu on the desktop rail and at the top of
 * the phone menu sheet. Remove it once the launch reset has happened.
 */
export function LaunchNotice() {
    return (
        <aside className="launch-notice" aria-label="Launch notice">
            <strong>Reset coming</strong>
            <p>The official launch is happening soon. Join the Discord for more information.</p>
            <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer">Join the Discord <span aria-hidden="true">↗</span></a>
        </aside>
    );
}
