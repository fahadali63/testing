// Placeholder used until the real Pinboard adapter is wired in. Sync is a no-op.
export default {
  name: 'Not connected',
  isReady: () => false,
  async list() { return []; },
  async create() { throw new Error('No Pinboard adapter configured'); },
  async update() { throw new Error('No Pinboard adapter configured'); },
  async remove() {},
};
