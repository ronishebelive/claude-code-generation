// Where the board is kept.
//
// In a Claude artifact whose viewer can save, each person's own dreams are
// documents in their private space (data/users/<id>/), so the board follows them
// from phone to computer. Shared boards live under boards/<id>/: the board itself,
// one document per member (members/<their id>) and one per dream (dreams/<id>).
// Each person keeps the list of boards they joined in their private settings.
//
// Anywhere else (a local copy, a viewer who may not save) everything stays in
// this browser's localStorage, as before, and shared boards are not available.

const storageKey = 'yom-echad-v1';
const maxDocBytes = 250_000;
const encoder = new TextEncoder();
const codeLetters = 'abcdefghjkmnpqrstuvwxyz23456789';

function valid(saved) {
  return Boolean(saved && Array.isArray(saved.dreams) && Array.isArray(saved.shared));
}

// JSON with sorted keys, so the same content always compares equal.
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(item => item === undefined ? 'null' : stable(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const plain = value => JSON.parse(JSON.stringify(value ?? {}));
const randomId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function randomCode() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => codeLetters[byte % codeLetters.length]).join('');
}

function withoutBoard(dream) {
  const { boardId, ...rest } = dream;
  return rest;
}

// Newest first; dreams added together keep the order they were added in.
function byNewest(a, b) {
  return (b.addedAt ?? 0) - (a.addedAt ?? 0) || String(a.id).localeCompare(String(b.id));
}

export function createStore({ fallback, demoSharedIds = new Set(), onChange, onStatus, onWriteError }) {
  let localSaved = null;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (valid(saved)) localSaved = saved;
  } catch {
    // Storage can be missing; the first visit still works.
  }
  let data = localSaved ? { ...fallback(), ...localSaved } : fallback();
  const runtime = typeof globalThis.claude?.use === 'function' ? globalThis.claude : null;
  let status = runtime ? 'connecting' : 'local';
  let showingCache = false;
  let db = null;
  let user = null;
  let uid = '';
  let assets = null;
  let adopted = false;
  let editedLocally = false;
  let inflight = 0;
  let readOnly = false;
  let personal = null;
  const boards = new Map();
  const known = new Map();
  const chains = new Map();
  const skipped = new Map();
  const mine = () => `data/users/${uid}`;

  function setStatus(next) {
    if (status === next) return;
    status = next;
    onStatus(status);
  }

  function saveLocal(state) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  function toLocal() {
    if (status === 'connecting') setStatus('local');
  }

  // ---- the shape of the data in the account ----

  // The part of the board kept in the person's own private space. Private lists
  // live here too, so nobody else can open them.
  function personalOf(state) {
    const privateLists = state.privateLists ?? [];
    const privateIds = new Set(privateLists.map(list => list.id));
    return {
      interests: state.interests ?? [],
      sharedName: state.sharedName ?? '',
      examplesDismissed: Boolean(state.examplesDismissed),
      boardIds: state.boardIds ?? [],
      dreams: state.dreams ?? [],
      legacyShared: state.legacyShared ?? [],
      privateLists,
      privateDreams: (state.shared ?? state.privateDreams ?? []).filter(dream => privateIds.has(dream.boardId)).sort(byNewest),
    };
  }

  function docsOf(state) {
    const docs = new Map();
    docs.set(`${mine()}/settings`, plain({
      interests: state.interests ?? [],
      sharedName: state.sharedName ?? '',
      examplesDismissed: Boolean(state.examplesDismissed),
      boardIds: state.boardIds ?? [],
      privateLists: state.privateLists ?? [],
      order: { dreams: state.dreams.map(dream => dream.id) },
    }));
    for (const dream of state.dreams) docs.set(`${mine()}/d_${dream.id}`, plain({ list: 'dreams', dream }));
    // Dreams of the old one-person "together" list wait here until a real board takes them.
    for (const dream of state.legacyShared ?? []) docs.set(`${mine()}/d_${dream.id}`, plain({ list: 'shared', dream }));
    const joined = new Set(state.boardIds ?? []);
    const privateIds = new Set((state.privateLists ?? []).map(list => list.id));
    for (const dream of state.shared ?? []) {
      if (privateIds.has(dream.boardId)) {
        docs.set(`${mine()}/d_${dream.id}`, plain({ list: 'private', listId: dream.boardId, dream: withoutBoard(dream) }));
      } else if (joined.has(dream.boardId)) {
        docs.set(`boards/${dream.boardId}/dreams/${dream.id}`, plain({ dream: withoutBoard(dream) }));
      }
    }
    return docs;
  }

  function personalFrom(docs) {
    let settings = {};
    const lists = { dreams: [], shared: [], private: [] };
    for (const doc of docs) {
      const body = plain(doc.data());
      if (doc.id === 'settings') settings = body;
      else if (doc.id.startsWith('d_') && body.dream?.id && lists[body.list]) {
        lists[body.list].push(body.list === 'private' ? { ...body.dream, boardId: body.listId } : body.dream);
      }
    }
    const privateLists = Array.isArray(settings.privateLists) ? settings.privateLists : [];
    const privateIds = new Set(privateLists.map(list => list.id));
    const order = settings.order?.dreams ?? [];
    // A dream missing from the saved order is newer than it: put it first.
    const dreams = lists.dreams.map(dream => [order.indexOf(dream.id), dream]).sort((a, b) => a[0] - b[0]).map(([, dream]) => dream);
    return {
      interests: settings.interests ?? [],
      sharedName: settings.sharedName ?? '',
      examplesDismissed: Boolean(settings.examplesDismissed),
      boardIds: settings.boardIds ?? [],
      dreams,
      legacyShared: lists.shared.filter(dream => !demoSharedIds.has(dream.id)),
      privateLists,
      privateDreams: lists.private.filter(dream => privateIds.has(dream.boardId)).sort(byNewest),
    };
  }

  function compose() {
    const ids = (personal.boardIds ?? []).filter(id => boards.get(id)?.info);
    const { privateDreams, ...rest } = personal;
    return {
      ...rest,
      boards: [
        ...ids.map(id => ({ id, ...boards.get(id).info, members: boards.get(id).members })),
        ...personal.privateLists.map(list => ({ ...list, private: true, createdBy: uid, members: [uid] })),
      ],
      shared: [...ids.flatMap(id => [...boards.get(id).dreams].sort(byNewest)), ...privateDreams],
    };
  }

  function changed() {
    if (status !== 'cloud' || !personal) return;
    const next = compose();
    if (stable(next) === stable(data)) return;
    data = next;
    onChange(data);
  }

  // ---- writing ----

  function failed(error) {
    if (status !== 'cloud') return;
    known.clear();
    editedLocally = true;
    saveLocal(data);
    setStatus('local');
    onWriteError(error?.code);
  }

  function write(path, operation) {
    const ref = db.doc(path);
    inflight += 1;
    const run = (chains.get(path) ?? Promise.resolve())
      .then(() => operation(ref))
      .catch(async error => {
        if (error?.code !== 'unavailable') throw error;
        await new Promise(resolve => setTimeout(resolve, 700 + Math.random() * 900));
        return operation(ref);
      })
      .then(() => true, error => {
        failed(error);
        return false;
      })
      .finally(() => {
        inflight -= 1;
        settled();
      });
    chains.set(path, run);
    return run;
  }

  function sync(state) {
    const want = docsOf(state);
    const joined = new Set(state.boardIds ?? []);
    const jobs = [];
    for (const [path, body] of want) {
      const text = stable(body);
      if (known.get(path) === text) continue;
      known.set(path, text);
      jobs.push(write(path, ref => ref.set(body)));
    }
    for (const path of [...known.keys()]) {
      if (want.has(path)) continue;
      // A board whose details have not arrived yet is not on screen: its dreams stay.
      const board = path.match(/^boards\/([^/]+)\/dreams\//)?.[1];
      if (board && !(joined.has(board) && boards.get(board)?.info)) continue;
      known.delete(path);
      jobs.push(write(path, ref => ref.delete()));
    }
    return Promise.all(jobs).then(results => results.every(Boolean));
  }

  // ---- reading ----

  // While our own writes are still landing, a snapshot can show half of them:
  // `data` already holds the result, so skip it, and read that place again once
  // everything has landed, so a change someone else made meanwhile still shows.
  function skip(key, reread) {
    skipped.set(key, reread);
    if (inflight === 0) setTimeout(settled, 300);
  }

  function settled() {
    if (inflight > 0 || !skipped.size) return;
    const rereads = [...skipped.values()];
    skipped.clear();
    // A failed read only means waiting for the next snapshot; it must never stop a save.
    for (const reread of rereads) Promise.resolve().then(reread).catch(() => {});
  }

  // Applies snapshots of one place, from its listener or from a fresh read.
  function follow(key, ref, apply) {
    // A fresh read made once nothing is in flight shows the stored state, whatever its flags.
    const handle = (snap, reread = false) => {
      if (inflight > 0 || (!reread && snap.metadata.hasPendingWrites)) {
        skip(key, () => ref.get().then(next => handle(next, true), () => {}));
        return;
      }
      apply(snap);
    };
    return ref.onSnapshot(snap => handle(snap), () => {});
  }

  function watchBoard(id) {
    if (boards.has(id)) return boards.get(id);
    const entry = { info: null, members: [], dreams: [], stops: [] };
    boards.set(id, entry);
    const base = `boards/${id}`;
    const current = () => boards.get(id) === entry;
    entry.stops.push(follow(base, db.doc(base), snap => {
      if (!current()) return;
      entry.info = snap.exists ? plain(snap.data()) : null;
      changed();
    }));
    entry.stops.push(follow(`${base}/members`, db.collection(`${base}/members`), snap => {
      if (!current()) return;
      entry.members = snap.docs.map(doc => doc.id);
      changed();
    }));
    entry.stops.push(follow(`${base}/dreams`, db.collection(`${base}/dreams`), snap => {
      if (!current()) return;
      if (!snap.metadata.fromCache) {
        for (const path of [...known.keys()]) if (path.startsWith(`${base}/dreams/`)) known.delete(path);
        for (const doc of snap.docs) known.set(`${base}/dreams/${doc.id}`, stable(doc.data()));
      }
      entry.dreams = snap.docs
        .map(doc => plain(doc.data()).dream)
        .filter(dream => dream?.id)
        .map(dream => ({ ...dream, boardId: id }))
        .sort(byNewest);
      changed();
    }));
    return entry;
  }

  function unwatchBoard(id) {
    boards.get(id)?.stops.forEach(stop => typeof stop === 'function' && stop());
    boards.delete(id);
    for (const key of [...skipped.keys()]) if (key.startsWith(`boards/${id}`)) skipped.delete(key);
    for (const path of [...known.keys()]) if (path.startsWith(`boards/${id}/`)) known.delete(path);
  }

  function watchBoards(ids) {
    for (const id of ids) watchBoard(id);
  }

  function receive(snap, reread = false) {
    const docs = snap.docs;
    if (snap.metadata.fromCache) {
      // A copy from an earlier visit: show it, but write nothing until the store answers.
      if (status === 'connecting' && docs.length) {
        personal = personalFrom(docs);
        watchBoards(personal.boardIds);
        data = compose();
        showingCache = true;
        onChange(data);
      }
      return;
    }
    const first = !adopted;
    if (first) {
      if (status === 'local' && editedLocally) return;
      adopted = true;
    } else if (status !== 'cloud') {
      return;
    } else if (inflight > 0 || (!reread && snap.metadata.hasPendingWrites)) {
      skip('personal', () => db.collection(mine()).get().then(next => receive(next, true), () => {}));
      return;
    }
    for (const path of [...known.keys()]) if (path.startsWith(`${mine()}/`)) known.delete(path);
    for (const doc of docs) known.set(`${mine()}/${doc.id}`, stable(doc.data()));
    if (first) {
      showingCache = false;
      if (docs.length) {
        personal = personalFrom(docs);
      } else {
        // Nothing in the account yet. A board this browser kept from before moves
        // in; a first visit shows the examples without saving them.
        personal = personalOf({ ...data, legacyShared: localSaved ? data.shared.filter(dream => !demoSharedIds.has(dream.id)) : [] });
      }
      watchBoards(personal.boardIds);
      data = compose();
      setStatus('cloud');
      if (!docs.length && localSaved) {
        sync(data).then(ok => {
          try {
            if (ok) localStorage.removeItem(storageKey);
          } catch {
            // Nothing to clean up.
          }
        });
      }
      onChange(data);
      return;
    }
    // A change from another device.
    const next = personalFrom(docs);
    if (stable(next) === stable(personalOf(data))) return;
    personal = next;
    watchBoards(personal.boardIds);
    for (const id of [...boards.keys()]) if (!personal.boardIds.includes(id)) unwatchBoard(id);
    changed();
  }

  async function connect() {
    const timer = setTimeout(toLocal, 10000);
    try {
      const [dbSpace, userSpace] = await Promise.all([runtime.use('db'), runtime.use('user')]);
      const id = dbSpace && userSpace ? await userSpace.id() : null;
      // false means this viewer may only look (a Viewer of the page); null means not told.
      const allowed = id ? await Promise.resolve(userSpace.can?.('data.write')).catch(() => null) : null;
      if (!dbSpace || !id || allowed === false) {
        readOnly = allowed === false;
        clearTimeout(timer);
        toLocal();
        return;
      }
      db = dbSpace;
      user = userSpace;
      uid = String(id);
      runtime.use('assets').then(space => { assets = space; }, () => {});
      db.collection(mine()).onSnapshot(snap => {
        if (!snap.metadata.fromCache) clearTimeout(timer);
        receive(snap);
      }, error => {
        clearTimeout(timer);
        if (status === 'cloud') failed(error);
        else toLocal();
      });
    } catch {
      clearTimeout(timer);
      toLocal();
    }
  }

  if (runtime) connect();

  // Returns 'ok', or why the change could not be kept.
  function save(next) {
    if (status === 'connecting') return 'connecting';
    if (status === 'cloud') {
      const docs = docsOf(next);
      for (const body of docs.values()) {
        if (encoder.encode(stable(body)).length > maxDocBytes) return 'too-large';
      }
      personal = personalOf(next);
      for (const [id, entry] of boards) entry.dreams = (next.shared ?? []).filter(dream => dream.boardId === id);
      data = compose();
      sync(data);
      return 'ok';
    }
    if (!saveLocal(next)) return 'local-full';
    editedLocally = true;
    data = next;
    return 'ok';
  }

  return {
    get data() { return data; },
    get status() { return status; },
    get loading() { return status === 'connecting' && !showingCache; },
    get uid() { return uid; },
    get user() { return user; },
    get sharing() { return status === 'cloud'; },
    get readOnly() { return readOnly; },
    canUpload: () => status === 'cloud' && Boolean(assets),
    async uploadImage(blob) {
      const asset = await assets.upload(blob);
      return asset.url || `/_blob/${asset.id}`;
    },
    save,

    // ---- shared boards (only while sharing) ----

    createBoard(name) {
      const id = randomId();
      const info = { name, code: randomCode(), createdBy: uid, createdAt: Date.now() };
      const entry = watchBoard(id);
      entry.info = info;
      entry.members = [uid];
      write(`boards/${id}`, ref => ref.set(info));
      write(`boards/${id}/members/${uid}`, ref => ref.set({ joinedAt: Date.now() }));
      // The dreams of the old one-person list become the new board's first dreams.
      const moved = (data.legacyShared ?? []).map(dream => ({ ...dream, boardId: id, addedBy: uid, addedAt: dream.addedAt ?? Date.now() }));
      const result = save({ ...data, boardIds: [id, ...(data.boardIds ?? [])], legacyShared: [], shared: [...moved, ...data.shared] });
      return result === 'ok' ? id : null;
    },

    // Resolves {result: 'joined' | 'already' | 'not-found' | 'error', id, name}.
    async joinBoard(rawCode) {
      const code = String(rawCode ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!code) return { result: 'not-found' };
      let found;
      try {
        const snap = await db.collection('boards').where('code', '==', code).limit(1).get();
        found = snap.docs.find(doc => doc.exists);
        if (!found && snap.metadata?.fromCache) return { result: 'error' };
      } catch {
        return { result: 'error' };
      }
      if (!found) return { result: 'not-found' };
      const info = plain(found.data());
      if (data.boardIds?.includes(found.id)) return { result: 'already', id: found.id, name: info.name };
      const entry = watchBoard(found.id);
      entry.info = info;
      if (!entry.members.includes(uid)) entry.members = [...entry.members, uid];
      write(`boards/${found.id}/members/${uid}`, ref => ref.set({ joinedAt: Date.now() }));
      const result = save({ ...data, boardIds: [found.id, ...(data.boardIds ?? [])] });
      return result === 'ok' ? { result: 'joined', id: found.id, name: info.name } : { result: 'error' };
    },

    // A closed list of one's own: kept with the private dreams, never under boards/.
    createPrivateList(name) {
      const id = randomId();
      const list = { id, name, createdAt: Date.now() };
      return save({ ...data, privateLists: [...(data.privateLists ?? []), list] }) === 'ok' ? id : null;
    },

    renameBoard(id, name) {
      if (data.privateLists?.some(list => list.id === id)) {
        return save({ ...data, privateLists: data.privateLists.map(list => list.id === id ? { ...list, name } : list) }) === 'ok';
      }
      const entry = boards.get(id);
      if (!entry?.info) return false;
      entry.info = { ...entry.info, name };
      const info = entry.info;
      write(`boards/${id}`, ref => ref.set(info));
      data = compose();
      return true;
    },

    leaveBoard(id) {
      write(`boards/${id}/members/${uid}`, ref => ref.delete());
      unwatchBoard(id);
      return save({ ...data, boardIds: (data.boardIds ?? []).filter(board => board !== id), shared: data.shared.filter(dream => dream.boardId !== id) }) === 'ok';
    },

    deleteBoard(id) {
      if (data.privateLists?.some(list => list.id === id)) {
        return save({ ...data, privateLists: data.privateLists.filter(list => list.id !== id), shared: data.shared.filter(dream => dream.boardId !== id) }) === 'ok';
      }
      const entry = boards.get(id);
      for (const path of [...known.keys()]) {
        if (path.startsWith(`boards/${id}/dreams/`)) write(path, ref => ref.delete());
      }
      for (const member of entry?.members ?? []) write(`boards/${id}/members/${member}`, ref => ref.delete());
      write(`boards/${id}`, ref => ref.delete());
      unwatchBoard(id);
      return save({ ...data, boardIds: (data.boardIds ?? []).filter(board => board !== id), shared: data.shared.filter(dream => dream.boardId !== id) }) === 'ok';
    },
  };
}
