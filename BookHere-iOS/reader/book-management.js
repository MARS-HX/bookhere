export function bookChanges(input) {
  const changes = {};
  for (const [key, label, limit] of [['title','书名',160], ['author','作者',160], ['category','分类',40]]) {
    if (!Object.hasOwn(input || {}, key)) continue;
    const text = typeof input[key] === 'string' ? input[key].trim() : null;
    if (text === null || text.length > limit || (key === 'title' && !text)) {
      throw Object.assign(Error(`${label}格式无效。`), { status:400 });
    }
    changes[key] = key === 'author' && !text ? '未知作者' : text;
  }
  return changes;
}
