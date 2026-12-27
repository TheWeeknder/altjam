import type { Tokens, TokenStore } from '../../src/main/music/spotify/tokens.js';

export class MemoryTokenStore implements TokenStore {
  constructor(private tokens: Tokens | null = null) {}

  load(): Tokens | null {
    return this.tokens;
  }

  async save(tokens: Tokens): Promise<void> {
    this.tokens = tokens;
  }

  async clear(): Promise<void> {
    this.tokens = null;
  }
}
