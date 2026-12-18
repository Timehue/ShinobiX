import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function source(file) {
    return readFileSync(new URL('../shinobij.client/src/'+file, import.meta.url), 'utf8');
}

function props(file, component) {
    const tree = ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const figures = [];
    function visit(node) {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === component) {
            const attrs = {};
            for (const attribute of node.attributes.properties) {
                assert.ok(ts.isJsxAttribute(attribute), file+' spreads unchecked figure props');
                attrs[attribute.name.getText()] = attribute.initializer?.getText() ?? 'true';
            }
            figures.push(attrs);
        }
        ts.forEachChild(node, visit);
    }
    visit(tree);
    assert.ok(figures.length, file);
    return figures;
}

test('bundled sector actors always display style A with resident gaits', () => {
    const figure = source('components/SectorModelFigure.tsx');
    assert.match(figure, /style\s*=\s*["']A["']/);
    assert.match(figure, /self\s*=\s*false/);
    assert.match(figure, /playerGaits\s*=\s*self/);
    assert.match(figure, /selectSectorGaits\(bank,\s*style,\s*playerGaits\)/);
    for (const file of ['components/SectorWanderer.tsx', 'components/SectorWeeklyBossActor.tsx',
        'features/hushInfiltration/StrongholdDefender.tsx', 'screens/world-map/CoastPatrols.tsx']) {
        for (const actor of props(file, 'SectorModelFigure')) {
            for (const prop of ['style', 'self', 'playerGaits', 'equipped']) assert.equal(actor[prop], undefined, file+' '+prop);
        }
    }
    const shrine = props('features/hollowGate/HollowGateShrineView.tsx', 'HollowGateAvatar');
    const actors = shrine.filter(actor => !actor.modelKind.includes('starterModel('));
    assert.equal(actors.length, 2);
    for (const actor of actors) {
        for (const prop of ['self','sprintStyle','equipped']) assert.equal(actor[prop], undefined);
    }
    const [avatar] = props('features/hollowGate/HollowGateAvatar.tsx','SectorModelFigure');
    assert.equal(avatar.style, '{sprintStyle}');
    assert.equal(avatar.self, '{self}');
    assert.equal(avatar.playerGaits, undefined);
});

test('underground residents and party figures turn without taking the local player’s equipment', () => {
    for (const file of ['features/catacombs/CatacombsMobs.tsx', 'components/TrailFigures.tsx']) {
        for (const actor of props(file, 'HollowGateAvatar')) {
            assert.ok(actor.facing, file+' supplies a direction');
            for (const prop of ['self', 'sprintStyle', 'equipped']) assert.equal(actor[prop], undefined, file+' '+prop);
        }
    }
    for (const file of ['features/hollowGate/HollowGateShrineView.tsx', 'screens/DungeonMap.tsx', 'features/catacombs/CatacombsScreen.tsx']) {
        const players = props(file, 'HollowGateAvatar').filter(actor => actor.self === 'true');
        assert.equal(players.length, 1, file+' identifies exactly one local player');
        assert.ok(players[0].facing, file+' supplies a player direction');
        assert.match(players[0].modelKind, /starterModel\(/);
    }
});

test('resident peers retain their equipped model, selected style and player gaits', () => {
    const [peer] = props('components/ContinuousWorldPeers.tsx', 'SectorModelFigure');
    assert.equal(peer.equipped, '{model}');
    assert.equal(peer.style, '{style}');
    assert.equal(peer.terrainArt, '{terrainArt}');
    assert.equal(peer.playerGaits, '{Boolean(style || terrainArt)}');
    const [self] = props('components/ContinuousWorldSector.tsx', 'SectorModelFigure');
    assert.equal(self.equipped, '{equipped}');
    assert.equal(self.style, '{sprintStyle}');
    assert.equal(self.self, 'true');
});
