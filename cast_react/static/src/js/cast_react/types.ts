// Shapes of the data Django writes into the page: the player payload
// (`cast.player.build_player_payload`), and the signature of the comment form.

export interface CommentSecurityData {
  content_type: string;
  object_pk: string;
  timestamp: string | number;
  security_hash: string;
}

export interface Chapter {
  // The colour class of its stretch on the disc.
  hue?: string;
  start: number;
  title: string;
}

export interface Cue {
  start: number;
  end: number;
  speaker: string;
  text: string;
}

export interface AudioSource {
  type: string;
  src: string;
}

export interface PlayerPayload {
  audioId: number;
  title: string;
  subtitle: string;
  duration: number | null;
  permalink?: string;
  poster: string;
  sources: AudioSource[];
  chapters: Chapter[];
  transcript: { url: string } | null;
}
