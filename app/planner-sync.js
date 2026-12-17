// Mirrors the study tracker's courses to Firestore so the Daily Planner can show them live.
// Same Firebase project as the BCS tracker + Daily Planner, so the same Google account = same data.
// Firebase is loaded lazily (only in the browser, only when needed).

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBUle4ZEJa_DhuxH1PKp36GBCYSx-ffLiA",
  authDomain: "bcs-tracker-8fb9b.firebaseapp.com",
  projectId: "bcs-tracker-8fb9b",
  appId: "1:1041030935259:web:5c8b609728da50c2cd52fe",
};

let _fb = null;
async function fb() {
  if (_fb) return _fb;
  const [app, auth, fs] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
    import("firebase/firestore"),
  ]);
  const a = app.getApps().length ? app.getApp() : app.initializeApp(FIREBASE_CONFIG);
  _fb = { auth, fs, a, au: auth.getAuth(a), db: fs.getFirestore(a) };
  return _fb;
}

// Calls cb({user}) now and whenever the Firebase login changes. Returns an unsubscribe function.
export async function watchPlannerAuth(cb) {
  const f = await fb();
  return f.auth.onAuthStateChanged(f.au, (u) => cb(u || null));
}

// Opens Google sign-in (one tap, pre-filled with the study tracker email).
export async function connectPlanner(email) {
  const f = await fb();
  const p = new f.auth.GoogleAuthProvider();
  p.setCustomParameters({ prompt: "select_account", login_hint: email || "" });
  const r = await f.auth.signInWithPopup(f.au, p);
  const got = (r.user.email || "").toLowerCase();
  if (email && got !== email.toLowerCase()) {
    await f.auth.signOut(f.au);
    const err = new Error("Different Google account");
    err.code = "mismatch";
    throw err;
  }
  return r.user;
}

export async function disconnectPlanner() {
  const f = await fb();
  await f.auth.signOut(f.au);
}

// Writes the courses to study/{uid}. The planner reads this document live.
export async function pushPlannerData(courses, appliedT = 0) {
  const f = await fb();
  const u = f.au.currentUser;
  if (!u) throw new Error("not signed in");
  // If the planner changed something we haven't applied yet, don't overwrite it: apply first.
  try {
    const cur = await f.fs.getDoc(f.fs.doc(f.db, "study", u.uid));
    const d = cur.exists() ? cur.data() : null;
    if (d && d.src === "planner" && (d.t || 0) > appliedT) return false;
  } catch (e) {}
  const t = Date.now();
  const slim = (courses || []).map((c) => ({
    id: c.id,
    name: c.name,
    credit: c.credit,
    teacher1: c.teacher1 || "",
    teacher2: c.teacher2 || "",
    isPinned: !!c.isPinned,
    ctMarks: c.ctMarks || [],
    assignmentMark: c.assignmentMark ?? null,
    attendanceMark: c.attendanceMark ?? null,
    chapters: (c.chapters || []).map((ch) => ({
      id: ch.id,
      name: ch.name,
      teacher: ch.teacher,
      done: !!ch.done,
      topics: (ch.topics || []).map((tp) => ({ id: tp.id, name: tp.name, done: !!tp.done })),
    })),
  }));
  await f.fs.setDoc(f.fs.doc(f.db, "study", u.uid), {
    j: JSON.stringify({ v: 1, courses: slim }),
    t,
    src: "study",
    email: u.email || "",
  });
  return true;
}

// Silent sign-in using the Google ID token from the normal login. No popup, no click.
// If Firebase is already signed in with the same account, this does nothing.
export async function autoConnectPlanner(idToken, email) {
  const f = await fb();
  await f.au.authStateReady();
  const cur = f.au.currentUser;
  if (cur && (cur.email || "").toLowerCase() === (email || "").toLowerCase()) return cur;
  const cred = f.auth.GoogleAuthProvider.credential(idToken);
  const r = await f.auth.signInWithCredential(f.au, cred);
  if ((r.user.email || "").toLowerCase() !== (email || "").toLowerCase()) {
    await f.auth.signOut(f.au);
    throw new Error("mismatch");
  }
  return r.user;
}

// Calls cb(data) whenever the planner edits the courses (chapter ticks, marks).
export async function listenPlannerEdits(cb) {
  const f = await fb();
  let un = null;
  const stop = f.auth.onAuthStateChanged(f.au, (u) => {
    if (un) un();
    un = null;
    if (!u) return;
    un = f.fs.onSnapshot(
      f.fs.doc(f.db, "study", u.uid),
      (s) => {
        const d = s.exists() ? s.data() : null;
        if (d && d.src === "planner") cb(d);
      },
      () => {}
    );
  });
  return () => { stop(); if (un) un(); };
}

// ---- Main storage for the study tracker: studyApp/{uid} ----
async function myDoc(email) {
  const f = await fb();
  await f.au.authStateReady();
  const u = f.au.currentUser;
  if (!u || (u.email || "").toLowerCase() !== (email || "").toLowerCase()) throw new Error("Google not connected");
  return { f, ref: f.fs.doc(f.db, "studyApp", u.uid) };
}

export async function loadStudyData(email) {
  const { f, ref } = await myDoc(email);
  const s = await f.fs.getDocFromServer(ref);
  return s.exists() ? JSON.parse(s.data().j) : null;
}

export async function saveStudyData(email, json) {
  const { f, ref } = await myDoc(email);
  await f.fs.setDoc(ref, { j: json, t: Date.now() });
}
