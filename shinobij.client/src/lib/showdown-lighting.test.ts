import assert from "node:assert/strict";
import { test } from "node:test";
import {
    Bone, BoxGeometry, BufferGeometry, Camera, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
    PointLight, Scene, Skeleton, SkinnedMesh, Sphere, Texture, Uint16BufferAttribute, WebGLRenderTarget,
    type WebGLRenderer,
} from "three";
import { coverVacantShowdownLights, createShowdownWarmup, prepareShowdownReserve } from "./showdown-lighting";

function arena() {
    const scene = new Scene();
    const fighter = new Group();
    const light = new PointLight();
    scene.add(fighter);
    fighter.add(light);
    const camera = new Camera();
    const programs: object[] = [];
    const previous = new WebGLRenderTarget();
    const target = new WebGLRenderTarget();
    const compiled: WebGLRenderTarget[] = [];
    let active = previous;
    let fail = false;
    const gl = {
        info: { programs },
        getRenderTarget: () => active,
        setRenderTarget: (next: WebGLRenderTarget) => { active = next; },
        compile(world: Scene, view: Camera) {
            assert.equal(world, scene);
            assert.equal(view, camera);
            if (fail) throw new Error("compile failed");
            compiled.push(active);
            programs.push({});
        },
    };
    const warm = createShowdownWarmup(gl as unknown as WebGLRenderer, scene, camera);
    return { warm, gl, previous, target, compiled, programs, fighter, light, scene, fail: (value: boolean) => { fail = value; } };
}

test("late companion lights change the program for hidden effects during the same planning beat", () => {
    const { warm, gl, previous, target, compiled, programs, fighter, light } = arena();
    const planning = {};
    fighter.visible = false;
    warm(target, planning);
    assert.equal(gl.getRenderTarget(), previous);
    fighter.visible = true;
    programs.push({});
    warm(target, planning);
    assert.deepEqual(compiled, [target, target]);
    assert.equal(gl.getRenderTarget(), previous);
    light.intensity = 0;
    programs.push({});
    warm(target, {});
    assert.equal(compiled.length, 2, "intensity changes do not select a different program");
});

test("a switch reusing cached programs checks camera layers without scanning every frame", t => {
    const { warm, target, compiled, scene, light, programs } = arena();
    const scan = t.mock.method(scene, "traverseVisible");
    const first = {};
    warm(target, first);
    const otherBuffer = new WebGLRenderTarget();
    warm(otherBuffer, first);
    warm(target, first);
    assert.equal(scan.mock.callCount(), 1);
    programs.push({});
    warm(otherBuffer, first);
    assert.equal(compiled.length, 1);
    light.layers.set(2);
    warm(otherBuffer, {});
    assert.deepEqual(compiled, [target, otherBuffer]);
});

test("a failed warmup restores the previous target and can retry in the same beat", () => {
    const { warm, gl, previous, target, compiled, fail } = arena();
    const beat = {};
    fail(true);
    assert.throws(() => warm(target, beat), /compile failed/);
    assert.equal(gl.getRenderTarget(), previous);
    fail(false);
    warm(target, beat);
    assert.deepEqual(compiled, [target]);
});

test("the friendly and rival seals keep their light slots across a switch and a knockout", () => {
    const { warm, scene, target, compiled } = arena();
    const standby = new Group();
    scene.add(standby);
    for (let i = 0; i < 3; i++) standby.add(new PointLight(0xffffff, 0));
    const fighter = (lights: number) => {
        const actor = new Group();
        actor.userData.showdownLights = lights;
        for (let i = 0; i < lights; i++) actor.add(new PointLight());
        scene.add(actor);
        return actor;
    };
    const ally = fighter(2), rival = fighter(1), reserve = fighter(2);
    const check = (vacancies: number) => {
        coverVacantShowdownLights(standby);
        assert.equal(standby.children.filter(child => child.visible).length, vacancies);
        warm(target, {});
        assert.equal(compiled.length, 1);
    };
    reserve.visible = false;
    check(0);
    ally.visible = false;
    check(2);
    reserve.visible = true;
    check(0);
    rival.visible = false;
    check(1);
    reserve.visible = false;
    check(3);
    standby.removeFromParent();
    coverVacantShowdownLights(standby);
});

test("preparing a hidden reserve reuses its painted maps and existing depth bounds", t => {
    const cast = new Group();
    cast.visible = false;
    const coat = new Texture(), trim = new Texture();
    const paint = new MeshStandardMaterial({ map: coat });
    const rig = new BufferGeometry();
    rig.setAttribute("position", new Float32BufferAttribute([-1, 0, 0, 1, 0, 0], 3));
    rig.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(8), 4));
    rig.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4));
    const body = new SkinnedMesh(rig, [paint, new MeshStandardMaterial({ map: trim })]);
    const bone = new Bone();
    body.add(bone);
    body.bind(new Skeleton([bone]));
    bone.position.y = 2;
    const wing = new SkinnedMesh(new BoxGeometry(), paint);
    const bound = new Sphere();
    wing.boundingSphere = bound;
    const cached = t.mock.method(wing, "computeBoundingSphere");
    const effects = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map: new Texture() }));
    cast.add(body, wing, effects);
    cast.updateMatrixWorld(true);
    const uploaded: Texture[] = [];
    prepareShowdownReserve({ initTexture(map) { uploaded.push(map); } }, cast);
    assert.deepEqual(uploaded, [coat, trim]);
    assert.equal(uploaded[0], paint.map);
    assert.equal(body.boundingSphere?.radius, 1);
    assert.equal(body.boundingSphere?.center.y, 2);
    assert.equal(cached.mock.callCount(), 0);
    assert.equal(wing.boundingSphere, bound);
    assert.equal(cast.visible, false);
});
