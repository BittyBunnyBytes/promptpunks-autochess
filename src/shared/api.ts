export type State = {
  day: number;
  /** Null when signed out. */
  name: string | null;
  best: number; rank: number;
  top: { name: string; score: number }[];
};
export type Finish = { day: number; log: number[] };
export type Finished = State & { score: number; place: number; saved: boolean };
