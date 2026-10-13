// Node stub: an empty in-memory AsyncStorage, so the food log reads as an empty day and every
// prompt carries the same "nothing eaten yet" context (a stable baseline across runs).
const store = new Map();
const AsyncStorage = {
  async getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  async setItem(key, value) {
    store.set(key, String(value));
  },
  async removeItem(key) {
    store.delete(key);
  },
  async multiRemove(keys) {
    for (const k of keys) store.delete(k);
  },
  async getAllKeys() {
    return [...store.keys()];
  },
};
export default AsyncStorage;
