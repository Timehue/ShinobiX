import { GameLettering } from "../components/GameLettering";
import { useState } from "react";
import "../styles/battle-skin.css";
import type { Screen } from "../types/core";
import type { Character } from "../types/character";
import { isStoryContentVillage } from "../lib/story-content-contract";
import { BackToVillageButton } from "../components/BackToVillageButton";
import { BannerRewards } from "../components/BannerRewards";
import { StoryJourney } from "../components/StoryJourney";
import { LivingChronicle } from "../components/LivingChronicle";
import { StoryContentBoundary } from "../components/StoryContentBoundary";

export function StoryArchiveHall({
    character,
    setScreen,
    onResumeStory,
    sharedImages,
}: {
    character: Character;
    setScreen: (screen: Screen) => void;
    onResumeStory?: () => void;
    sharedImages?: Record<string, string>;
}) {
    const village = character.storyVillage || character.village;
    const [section, setSection] = useState<"stories" | "chronicle">("stories");
    if (!isStoryContentVillage(village)) throw new Error(`No story content is published for ${village || "this village"}.`);
    return (
        <div className="card cinematic-card story-hall-archive">
            <BackToVillageButton onClick={() => setScreen("village")} />
            <header className="story-hall-heading">
                <p className="act-label">VILLAGE MEMORY · LIVING RECORD</p>
                <h1><GameLettering text="Story Hall" /></h1>
                <p>Revisit the road you chose, then see the deeds your world has preserved around it.</p>
            </header>
            <nav className="story-hall-tabs" aria-label="Story Hall sections">
                <button type="button" aria-pressed={section === "stories"} onClick={() => setSection("stories")}>
                    Completed stories
                </button>
                <button type="button" aria-pressed={section === "chronicle"} onClick={() => setSection("chronicle")}>
                    Living Chronicle
                </button>
            </nav>
            {section === "stories" ? (
                <StoryContentBoundary village={village} onReturn={() => setScreen("village")}>
                    <BannerRewards ids={["first-light", "daybreak"]} character={character} navigate={setScreen} />
                    <StoryJourney character={character} onReturnToVillage={() => setScreen("village")} onResumeStory={onResumeStory} sharedImages={sharedImages} />
                </StoryContentBoundary>
            ) : (
                <LivingChronicle key={`${character.name}:${character.clan ?? ""}`} character={character} />
            )}
        </div>
    );
}

// Training screens (stat training, jutsu seal/paid training) moved to ./screens/Training.

// CardVisual / ClanImageMark / LeaderPortrait moved to ./components/Marks.
