export type SpeechOwner = 'global' | 'reader' | 'briefing' | 'squawk';

export interface SpeechSnapshot {
  owner: SpeechOwner | null;
  itemId: string | null;
  status: 'idle' | 'playing' | 'paused';
}

type SpeechListener = (snapshot: SpeechSnapshot) => void;

class UnifiedSpeechController {
  private snapshot: SpeechSnapshot = {
    owner: null,
    itemId: null,
    status: 'idle',
  };

  private listeners = new Set<SpeechListener>();
  private sessionToken = 0;

  private emit() {
    const next = { ...this.snapshot };
    for (const listener of this.listeners) {
      try {
        listener(next);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  public getSnapshot(): SpeechSnapshot {
    return { ...this.snapshot };
  }

  public subscribe(listener: SpeechListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public speak(options: {
    owner: SpeechOwner;
    text: string;
    itemId?: string | null;
    rate?: number;
  }): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }

    // Never interrupt active user-initiated audio with background auto-squawk
    if (
      options.owner === 'squawk' &&
      this.snapshot.status === 'playing' &&
      this.snapshot.owner &&
      this.snapshot.owner !== 'squawk'
    ) {
      return false;
    }

    const cleanText = options.text.trim();
    if (!cleanText) return false;

    const token = ++this.sessionToken;
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    if (typeof options.rate === 'number' && options.rate > 0) {
      utterance.rate = options.rate;
    }

    utterance.onend = () => {
      if (this.sessionToken !== token) return;
      this.snapshot = { owner: null, itemId: null, status: 'idle' };
      this.emit();
    };

    utterance.onerror = () => {
      if (this.sessionToken !== token) return;
      this.snapshot = { owner: null, itemId: null, status: 'idle' };
      this.emit();
    };

    this.snapshot = {
      owner: options.owner,
      itemId: options.itemId ?? null,
      status: 'playing',
    };
    this.emit();

    window.speechSynthesis.speak(utterance);
    return true;
  }

  public pause(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (this.snapshot.status !== 'playing') return;
    window.speechSynthesis.pause();
    this.snapshot = { ...this.snapshot, status: 'paused' };
    this.emit();
  }

  public resume(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (this.snapshot.status !== 'paused') return;
    window.speechSynthesis.resume();
    this.snapshot = { ...this.snapshot, status: 'playing' };
    this.emit();
  }

  public stop(ownerFilter?: SpeechOwner): void {
    if (ownerFilter && this.snapshot.owner !== ownerFilter) {
      return;
    }
    this.sessionToken++;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.snapshot.status !== 'idle' || this.snapshot.owner !== null) {
      this.snapshot = { owner: null, itemId: null, status: 'idle' };
      this.emit();
    }
  }
}

export const speechController = new UnifiedSpeechController();
