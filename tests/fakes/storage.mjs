export class FakeStorage {
  #data = new Map();
  #errors = new Map();

  failNext(method, error = new DOMException("Storage unavailable", "SecurityError")) {
    this.#errors.set(method, error);
  }

  #check(method) {
    if (!this.#errors.has(method)) return;
    const error = this.#errors.get(method);
    this.#errors.delete(method);
    throw error;
  }

  get length() { return this.#data.size; }
  key(index) { return [...this.#data.keys()][index] ?? null; }

  getItem(key) {
    this.#check("getItem");
    return this.#data.get(String(key)) ?? null;
  }

  setItem(key, value) {
    this.#check("setItem");
    this.#data.set(String(key), String(value));
  }

  removeItem(key) {
    this.#check("removeItem");
    this.#data.delete(String(key));
  }

  clear() {
    this.#check("clear");
    this.#data.clear();
  }
}
