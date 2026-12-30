export interface ChatMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
  /** Local attachments; encoded as OpenAI image_url blocks only at the wire boundary. */
  images?: string[];
  /** Local atlas labels used to regroup images against bridge capabilities. */
  atlasLabels?: string[];
  /** DSH only. Resolve inside the session queue, never forward the renderer. */
  renderAtlas?: (limit: number) => Promise<ChatMsg[]>;
  atlasRevision?: string;
  atlasCatalog?: string;
  /** Local grouping only; never forwarded as an OpenAI message field. */
  purpose?: 'prefix' | 'spec' | 'contract' | 'check';
}

export interface DshSessionRequest {
  layout_inputs?: import('./layoutInputs').LayoutInputs;
  protocol_version: 1;
  session_mode?: 'dedicated';
  client_id?: string;
  task_id?: string;
  source_chat_id?: string;
  /** Optional assertion of the administrator-managed binding; the bridge loads the Skill. */
  skill_id?: string;
  /** Explicitly opt in/out of the administrator-bound Skill for this request. */
  skill_enabled?: boolean;
  layout_atlas?: { hash: string; message_indices: number[] };
  chat_id: string;
  session_id?: string;
  reuse_binding?: true;
  request_id: string;
  action: 'generate' | 'sync_rules' | 'reset';
  fixed_message_count: number;
  fixed_message_types: NonNullable<ChatMsg['purpose']>[];
  target?: { floor: number; swipe_id: number | null; revision: string };
}

export type WireMessage = { role: ChatMsg['role']; content: string | ({type:'text';text:string}|{type:'image_url';image_url:{url:string;detail:'high'}})[] };
