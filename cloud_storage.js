// cloud/storage.js — Persistencia híbrida (LocalStorage + respaldo opcional en la nube) para PIÑA DAW
const LOCAL_KEY = 'pina_daw_projects_v002';
const SESSION_KEY = 'pina_daw_session_v1';

export class CloudProjectStore {
  constructor({ endpointUrl = null } = {}) {
    this.endpointUrl = endpointUrl;
    this.session = this.loadSession();
  }

  loadSession() {
    try {
      return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  }

  saveSession(user) {
    this.session = user;
    try {
      if (user) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Ignorar errores de cuota de almacenamiento local
    }
  }

  // Modo invitado / local sin dependencias externas
  signInGuest(displayName = 'Productor Local') {
    const user = {
      uid: 'guest_' + Math.random().toString(36).slice(2, 10),
      name: displayName.trim() || 'Productor Local',
      provider: 'guest',
      signedInAt: Date.now()
    };
    this.saveSession(user);
    return user;
  }

  signOut() {
    this.saveSession(null);
  }

  loadLocalProjects() {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  saveLocalProjects(projects) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(projects));
      return true;
    } catch {
      return false;
    }
  }

  async syncProjectsToCloud(projects) {
    this.saveLocalProjects(projects);
    if (!this.endpointUrl || !this.session) {
      return { synced: false, mode: 'local' };
    }

    try {
      const res = await fetch(this.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.session.token || ''}`
        },
        body: JSON.stringify({
          uid: this.session.uid,
          updatedAt: Date.now(),
          projects
        })
      });
      if (!res.ok) return { synced: false, mode: 'local-fallback' };
      return { synced: true, mode: 'cloud' };
    } catch {
      return { synced: false, mode: 'local-fallback' };
    }
  }
}
