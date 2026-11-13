export function isEnglishEpgText(value: string): boolean {
  return !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}\p{Number}]/u.test(value);
}
