import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeImageSource, publishSharedImage, deleteSharedImage, isAnimatedImageFile, compressDataUrl, compactImage, readImageFile, imageFileDataUrl, prepareImageFile, prepareGeneratedImage } from './shared-images.js';

test('safeImageSource allows raster images and rejects executable image schemes', () => {
    assert.equal(safeImageSource('https://images.example/avatar.png'), 'https://images.example/avatar.png');
    const internalImagePath = ['', 'api', 'img', 'avatar', 'rill'].join('/');
    assert.equal(safeImageSource(internalImagePath), internalImagePath);
    assert.equal(safeImageSource('data:image/png;base64,aGVsbG8='), 'data:image/png;base64,aGVsbG8=');
    assert.equal(safeImageSource('javascript:alert(1)'), '');
    assert.equal(safeImageSource('data:image/svg+xml,<svg onload=alert(1)>'), '');
    assert.equal(safeImageSource('https://user:secret@images.example/a.png'), '');
});

test('clearing a shared image deletes it instead of publishing a rejected empty image', async t => {
    const requests: RequestInit[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        requests.push(init);
        return new Response(null, { status: 200 });
    });
    assert.equal(await publishSharedImage('vn:example:page:0:actor:yura', ''), false);
    assert.equal(requests.length, 0, 'an empty save is not an explicit removal');
    assert.equal(await deleteSharedImage('vn:example:page:0:actor:yura'), true);
    assert.equal(requests[0].method, 'DELETE');
    assert.deepEqual(JSON.parse(requests[0].body as string), { id: 'vn:example:page:0:actor:yura' });
    assert.equal(await publishSharedImage('vn:example:page:0:actor:yura', 'data:image/png;base64,AAAA'), true);
    assert.equal(requests[1].method, 'POST');
    assert.equal(await publishSharedImage('vn:example:page:0:actor:yura', '/api/img?id=existing'), true);
    assert.equal(requests.length, 2);
});

test('a prototype-named id busts the misc cache, like any unknown prefix', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));
    const removed: string[] = [];
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { removeItem: (key: string) => { removed.push(key); } } });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
        else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    });
    for (const prefix of ['constructor', 'toString', '__proto__', 'jutsu']) {
        assert.equal(await publishSharedImage(`${prefix}:x`, 'data:image/png;base64,AAAA'), true);
    }
    assert.deepEqual(removed, ['imgcat:misc', 'imgcat:misc', 'imgcat:misc', 'imgcat:jutsu']);
});

test('publishing a companion card invalidates the pet category cache', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }));
    const removed: string[] = [];
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { removeItem: (key: string) => removed.push(key) } });
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
        else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    });
    assert.equal(await publishSharedImage('petcard:rare-3', 'data:image/png;base64,AAAA'), true);
    assert.deepEqual(removed, ['imgcat:pet']);
});

test('PNG uploads keep animation after large metadata and ignore marker text inside still pictures', async () => {
    const chunk = (kind: string, data: Uint8Array<ArrayBuffer>) => {
        const bytes = new Uint8Array(data.length + 12);
        new DataView(bytes.buffer).setUint32(0, data.length);
        bytes.set(new TextEncoder().encode(kind), 4);
        bytes.set(data, 8);
        return bytes;
    };
    const file = (...blocks: BlobPart[]) => new File([
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', new Uint8Array(13)), ...blocks,
    ], 'portrait.png', { type: 'image/png' });
    const control = chunk('acTL', new Uint8Array([0, 0, 0, 2, 0, 0, 0, 0]));
    const image = chunk('IDAT', new Uint8Array(30));
    assert.equal(await isAnimatedImageFile(file(chunk('tEXt', new Uint8Array(70_000)), control, image)), true);
    assert.equal(await isAnimatedImageFile(file(chunk('tEXt', new TextEncoder().encode('Description\0acTL')), image)), false);
    assert.equal(await isAnimatedImageFile(file(image, control)), false);
    assert.equal(await isAnimatedImageFile(file(control.slice(0, 10))), false);
});

test('WebP animation detection respects actual chunks and keeps GIF movement', async () => {
    const file = (body: string) => new File(['RIFF', new Uint8Array(4), 'WEBP', body], 'portrait.webp', { type: 'image/webp' });
    assert.equal(await isAnimatedImageFile(file('VP8X\x0a\0\0\0\x02' + '\0'.repeat(9))), true);
    assert.equal(await isAnimatedImageFile(file('VP8X\x0a\0\0\0' + '\0'.repeat(10) + 'ANIM\x06' + '\0'.repeat(9))), true);
    assert.equal(await isAnimatedImageFile(file('VP8L\x08\0\0\0ANIM1234')), false);
    assert.equal(await isAnimatedImageFile(new File(['GIF89a'], 'portrait', { type: 'application/octet-stream' })), true);
    assert.equal(await isAnimatedImageFile(new File([''], 'portrait.gif')), true);
});

test('an APNG keeps its bytes with a PNG label and a failed read rejects', async t => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'FileReader', previous);
        else Reflect.deleteProperty(globalThis, 'FileReader');
    });
    class Reader {
        result = '';
        onload = () => {};
        onerror = () => {};
        async readAsDataURL(blob: Blob) {
            if (!blob.size) return this.onerror();
            this.result = 'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64');
            this.onload();
        }
    }
    Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: Reader });
    const source = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 97, 99, 84, 76]);
    const url = await imageFileDataUrl(new File([source], 'portrait.apng', { type: 'image/apng' }));
    assert.equal(safeImageSource(url), 'data:image/png;base64,' + Buffer.from(source).toString('base64'));
    await assert.rejects(imageFileDataUrl(new File([], 'empty.png')), /read/);
});

test('a narrow portrait keeps at least one pixel and a lost canvas cannot stall the picker', async t => {
    const original = 'data:image/png;base64,AQID';
    let available = true;
    const canvas = {
        width: 0, height: 0,
        getContext: () => available ? { drawImage() {} } : null,
        toDataURL: () => 'data:image/webp;base64,AQID',
    };
    class Picture {
        width = 1;
        height = 4096;
        onload = () => {};
        set src(url: string) { if (url) this.onload(); }
    }
    for (const [key, value] of Object.entries({ Image: Picture, document: { createElement: () => canvas } })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, key, previous);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    assert.equal(await compressDataUrl(original, 256), 'data:image/webp;base64,AQID');
    assert.deepEqual([canvas.width, canvas.height], [1, 256]);
    available = false;
    assert.equal(await compressDataUrl(original, 256), original);
});

test('a damaged still or animation leaves the selected portrait alone and compression decodes just once', async t => {
    let decodes = 0;
    let broken = true;
    const alerts: string[] = [];
    const loaded: string[] = [];
    const sizes: number[] = [];
    class Reader {
        result = '';
        onload = () => {};
        readAsDataURL(blob: Blob) {
            this.result = 'data:' + blob.type + ';base64,AQID';
            this.onload();
        }
    }
    class Picture {
        width = 1024;
        height = 512;
        onload = () => {};
        onerror = () => {};
        set src(_url: string) {
            decodes++;
            if (broken) this.onerror();
            else this.onload();
        }
    }
    const makeCanvas = () => ({
        width: 0, height: 0,
        getContext: () => ({ drawImage() {} }),
        toDataURL() { sizes.push(this.width); return 'data:image/webp;base64,AQID'; },
    });
    for (const [key, value] of Object.entries({
        FileReader: Reader, Image: Picture, alert: (message: string) => alerts.push(message), document: { createElement: makeCanvas },
    })) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (previous) Object.defineProperty(globalThis, key, previous);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    const pick = async (kind: string) => {
        readImageFile(new File(['damaged'], 'avatar.' + kind, { type: 'image/' + kind }), url => loaded.push(url));
        await new Promise<void>(resolve => setImmediate(resolve));
    };
    for (const kind of ['png', 'gif', 'webp']) await pick(kind);
    assert.equal(alerts.length, 3);
    assert.deepEqual(loaded, []);
    await assert.rejects(prepareGeneratedImage('data:image/png;base64,AQID', 1024), /could not be read/);
    broken = false;
    await pick('gif');
    assert.deepEqual(loaded, ['data:image/gif;base64,AQID']);
    assert.deepEqual(sizes, []);
    decodes = 0;
    await compactImage('data:image/png;base64,AQID', 300, 0);
    assert.equal(decodes, 1);
    assert.deepEqual(sizes, [300, 300, 300, 300, 256, 256, 256]);
    sizes.length = 0;
    await prepareImageFile(new File(['image'], 'backdrop.png', { type: 'image/png' }), 1024);
    await prepareGeneratedImage('data:image/png;base64,AQID', 1024);
    assert.deepEqual(sizes, [1024, 1024]);
});

test('closed editors cannot start a publish or delete using a later session', async t => {
    let called = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        called++;
        return new Response(null, { status: 200 });
    });
    const controller = new AbortController();
    controller.abort();
    assert.equal(await publishSharedImage('event:wilds:pet', 'data:image/png;base64,AQID', controller.signal), false);
    assert.equal(await deleteSharedImage('event:wilds:pet', controller.signal), false);
    assert.equal(called, 0);
});

test('a generated dungeon image must contain new inline image data', async () => {
    for (const value of [undefined, 3, {}, 'https://example.invalid/stale.png', '/api/img?id=old', 'data:text/plain;base64,AQID']) {
        await assert.rejects(prepareGeneratedImage(value, 1024), /did not return an image/);
    }
});
