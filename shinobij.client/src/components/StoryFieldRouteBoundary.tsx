import { Suspense, type ReactNode } from "react";
import { readStoryFieldContent } from "../lib/story-field-content-loader";
import { preloadStoryRoadContent, readStoryRoadContent } from "../lib/story-road-content-loader";
import { StoryFieldContentBoundary } from "./StoryFieldContentBoundary";

function StoryFieldContentGate({ children }: { children: ReactNode }) {
    preloadStoryRoadContent();
    readStoryFieldContent();
    readStoryRoadContent();
    return children;
}

export function StoryFieldRouteBoundary({ children, onReturn, fallback }: { children: ReactNode; onReturn: () => void; fallback: ReactNode }) {
    return <StoryFieldContentBoundary onReturn={onReturn}>
        <Suspense fallback={fallback}>
            <StoryFieldContentGate>{children}</StoryFieldContentGate>
        </Suspense>
    </StoryFieldContentBoundary>;
}
