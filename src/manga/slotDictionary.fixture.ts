// Independent decoder used only by tests of the outbound protocol.
export function expandCatalog(text: string): string {
  const definitions = new Map<string,string>();
  for (const match of text.matchAll(/^(@S\d+)=(.+)$/gm)) {
    if (definitions.has(match[1])) throw new Error('duplicate slot definition');
    definitions.set(match[1], match[2]);
  }
  return text.replace(/；槽位 (@S\d+)(?=；|$)/gm, (_, ref) => {
    const keys = definitions.get(ref);
    if (!keys) throw new Error('missing slot definition ' + ref);
    return '；槽位 ' + keys;
  });
}
