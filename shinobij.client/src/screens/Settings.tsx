import { GameLettering } from "../components/GameLettering";
import { useEffect, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../types/character';
import { ChangePasswordCard } from '../components/ChangePasswordCard';
import { ChangeAccountNameCard } from '../components/ChangeAccountNameCard';
import { RecoveryCodeCard } from '../components/RecoveryCodeCard';
import { GoogleLinkCard } from '../components/GoogleLinkCard';
import { SignOutOtherDevicesCard } from '../components/SignOutOtherDevicesCard';
import { AccountDeletionCard } from '../components/AccountDeletionCard';
import { getVillageView, setVillageView } from '../lib/village-view';
import { getReaderMode, setReaderMode, type ReaderMode } from '../lib/reader-preference';
import { getAudioVolume, isAudioMuted, setAudioMuted, setAudioVolume, subscribeAudioMute } from '../lib/pet-music';
import { primeGameAudio } from '../lib/game-audio';
import { residencePreference, setResidencePreference } from '../lib/residence-preferences';
import { BRIGHTNESS_DEFAULT, BRIGHTNESS_MAX, BRIGHTNESS_MIN, getDisplayBrightness, setDisplayBrightness } from '../lib/display-brightness';
import { reduceMotionEnabled, setReduceMotion } from '../lib/motion-preference';
import { fullSizeMenus, menuScaleAvailable, setFullSizeMenus } from '../lib/mobile-ui-scale';
import { IphoneInstallGuide } from '../components/IphoneInstallGuide';
import '../styles/settings.css';
import { CombatHotkeySettings } from '../components/CombatHotkeySettings';
import { useSprintStyle, saveSprintStyle, type SprintStyle } from '../lib/player-model';
import { saveWorldAvatar2d, usePlayerGaits, useSectorModelArtBase, useWorldModelArtBase } from '../lib/sector-obstacles';
import '../styles/combat-hotkeys.css';

export function Settings({ character, onVersionedCharacter, onDelete }: {
    character: Character; onVersionedCharacter: VersionedCharacterCommit; onDelete: () => Promise<void>;
}) {
    const [reader, setReader] = useState(getReaderMode);
    const [villageView, changeVillageView] = useState(getVillageView);
    const [muted, setMuted] = useState(isAudioMuted);
    const [volume, setVolume] = useState(getAudioVolume);
    const [homeSound, setHomeSound] = useState(() => residencePreference('sound'));
    const [homeCinema, setHomeCinema] = useState(() => residencePreference('cinematic'));
    const [brightness, setBrightness] = useState(getDisplayBrightness);
    const [calm, setCalm] = useState(reduceMotionEnabled);
    const [fullMenus, setFullMenus] = useState(fullSizeMenus);
    const gaits = usePlayerGaits();
    const style = useSprintStyle();
    // Shown only while the server ships models; the world copy is null when 2D is chosen.
    const modelsLive = useSectorModelArtBase() !== null, worldArt = useWorldModelArtBase();
    const changeBrightness = (level: number) => { setBrightness(level); setDisplayBrightness(level); };
    useEffect(() => subscribeAudioMute(() => { setMuted(isAudioMuted()); setVolume(getAudioVolume()); }), []);
    return <div className="settings-page card">
        <header className="menu-painting"><p className="settings-eyebrow">YOUR PREFERENCES</p><h1><GameLettering text="Settings" /></h1><p>Adjust sound, display, story playback, combat controls and your account.</p></header>
        <section className="settings-section" aria-labelledby="presentation-heading">
            <h2 id="presentation-heading">Story presentation</h2>
            <label htmlFor="settings-reader">Visual novel reader</label>
            <select id="settings-reader" data-gamepad-horizontal-select="true" value={reader} onChange={e => { const mode = e.target.value as ReaderMode; setReader(mode); setReaderMode(mode); }}>
                <option value="cinematic">Cinematic (recommended)</option><option value="classic">Classic (simple reader)</option>
            </select>
            <p className="settings-controller-hint" aria-hidden="true">Controller: D-pad up/down moves between settings; left/right changes choices or volume; A activates a toggle.</p>
            <p className="hint">Cinematic brings scenes to life. Classic uses a compact layout. Your story progress and choices stay the same.</p>
        </section>
        <section className="settings-section" aria-labelledby="audio-heading">
            <h2 id="audio-heading">Audio</h2>
            <div className="settings-volume-label"><label htmlFor="settings-volume">Master volume</label><output htmlFor="settings-volume">{Math.round(volume * 100)}%</output></div>
            <input id="settings-volume" type="range" min="0" max="100" step="1" value={Math.round(volume * 100)} onChange={e => setAudioVolume(Number(e.target.value) / 100)} />
            <label className="settings-check"><input type="checkbox" checked={muted} onChange={e => { setAudioMuted(e.target.checked); if (!e.target.checked) primeGameAudio(); }} />Mute all audio</label>
            <p className="hint">Controls music, story ambience, and sound effects. Reader and audio preferences are saved on this device.</p>
        </section>
        {gaits && <section className="settings-section" aria-labelledby="movement-heading">
            <h2 id="movement-heading">World movement</h2>
            <label htmlFor="settings-sprint">Running style</label>
            <select id="settings-sprint" data-gamepad-horizontal-select="true" value={style}
                onChange={event => saveSprintStyle(event.target.value as SprintStyle)}>
                <option value="A">A · Athletic sprint</option>
                <option value="B">B · Original</option>
                <option value="C">C · Ninja</option>
            </select>
        </section>}
        <section className="settings-section" aria-labelledby="display-heading">
            <h2 id="display-heading">Display</h2>
            <div className="settings-range-label"><label htmlFor="settings-brightness">Brightness</label><output htmlFor="settings-brightness">{brightness}%</output></div>
            <input id="settings-brightness" type="range" min={BRIGHTNESS_MIN} max={BRIGHTNESS_MAX} step="5" value={brightness} onChange={e => changeBrightness(Number(e.target.value))} />
            <div className="settings-range-ends" aria-hidden="true"><span>Darker</span><span>Lighter</span></div>
            {brightness !== BRIGHTNESS_DEFAULT && <button type="button" onClick={() => changeBrightness(BRIGHTNESS_DEFAULT)}>Reset to default</button>}
            <p className="hint">Makes the whole game lighter or darker. Saved on this device.</p>
            <label className="settings-check"><input type="checkbox" checked={calm} onChange={e => { setCalm(e.target.checked); setReduceMotion(e.target.checked); }} />Reduce motion and effects</label>
            <p className="hint">Calms animation, camera movement and visual effects, like your device's Reduce Motion setting. Some effects change the next time the game loads.</p>
            <label htmlFor="settings-village-view">Village view</label>
            <select id="settings-village-view" data-gamepad-horizontal-select="true" value={villageView}
                aria-describedby="village-view-hint" onChange={event => {
                    const view = event.target.value === 'walk' ? 'walk' : 'menu';
                    setVillageView(view);
                    changeVillageView(view);
                }}>
                <option value="walk">Walkable village (default)</option>
                <option value="menu">Classic menu</option>
            </select>
            <p id="village-view-hint" className="hint">Choose a destination from the menu or walk to its building. Applies to all four villages, Central and Sunscar Festival on this device. In Walkable, open Destinations to adjust zoom, names, effects and sound.</p>
            {menuScaleAvailable() && <>
                <label htmlFor="settings-menu-size">Menu size</label>
                <select id="settings-menu-size" data-gamepad-horizontal-select="true" value={fullMenus ? 'full' : 'compact'}
                    onChange={e => { const full = e.target.value === 'full'; setFullMenus(full); setFullSizeMenus(full); }}>
                    <option value="compact">Compact (default)</option><option value="full">Full size · larger text and buttons</option>
                </select>
            </>}
            {modelsLive && <label className="settings-check"><input type="checkbox" checked={!worldArt}
                onChange={event => saveWorldAvatar2d(event.target.checked)} />2D/3D avatar: use lightweight standing figures</label>}
        </section>
        <section className="settings-section" aria-labelledby="residence-heading">
            <h2 id="residence-heading">Village Home</h2>
            <label className="settings-check"><input type="checkbox" checked={homeSound}
                onChange={e => { setHomeSound(e.target.checked); setResidencePreference('sound', e.target.checked); }} />Courtyard sounds</label>
            <p className="hint">Water and wind chimes follow your master volume and mute settings.</p>
            <label className="settings-check"><input type="checkbox" checked={homeCinema}
                onChange={e => { setHomeCinema(e.target.checked); setResidencePreference('cinematic', e.target.checked); }} />Cinematic practice</label>
            <p className="hint">Hide menus when practice begins. Tap the courtyard or press Escape to bring them back.</p>
        </section>
        <IphoneInstallGuide />
        <CombatHotkeySettings key={character.name} player={character.name} />
        <section className="settings-section" aria-labelledby="account-heading">
            <h2 id="account-heading">Account &amp; sign-in</h2>
            <GoogleLinkCard playerName={character.name} />
            <ChangeAccountNameCard character={character} onVersionedCharacter={onVersionedCharacter} />
            <ChangePasswordCard playerName={character.name} />
            <RecoveryCodeCard playerName={character.name} />
            <SignOutOtherDevicesCard playerName={character.name} />
        </section>
        <AccountDeletionCard playerName={character.name} onDelete={onDelete} />
    </div>;
}
