import type { FlightSound } from './flight';

interface Note {
  from: number;
  to: number;
  hold: number;
  delay?: number;
  type?: OscillatorType;
}

const CUES: Record<FlightSound, readonly Note[]> = {
  wing: [{ from: 270, to: 590, hold: 0.092 }, { from: 490, to: 360, hold: 0.063, delay: 0.046 }],
  point: [{ from: 660, to: 660, hold: 0.096 }, { from: 990, to: 990, hold: 0.14, delay: 0.07 }],
  hit: [{ from: 166, to: 44, hold: 0.15, type: 'triangle' }],
  fall: [{ from: 322, to: 108, hold: 0.24, delay: 0.08, type: 'triangle' }],
};

export class FlightAudio {
  private context?: AudioContext;
  private output?: GainNode;

  unlock(): void {
    if (!window.AudioContext) return;
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive' });
      this.output = this.context.createGain();
      this.output.gain.value = 0.4;
      this.output.connect(this.context.destination);
    }
    if (this.context.state !== 'running') {
      void this.context.resume().catch(() => {});
    }
  }

  play(cue: FlightSound): void {
    const context = this.context;
    if (!context || !this.output) return;
    const now = context.currentTime;

    for (const note of CUES[cue]) {
      const start = now + (note.delay ?? 0);
      const end = start + note.hold;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = note.type ?? 'sine';
      oscillator.frequency.setValueAtTime(note.from, start);
      oscillator.frequency.exponentialRampToValueAtTime(note.to, end);
      envelope.gain.setValueAtTime(0.001, start);
      envelope.gain.exponentialRampToValueAtTime(0.25, start + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.001, end);
      oscillator.connect(envelope).connect(this.output);
      oscillator.onended = () => {
        oscillator.disconnect();
        envelope.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(end);
    }
  }
}
