export type SeedCloze = {
  /** English sentence with the target word replaced by "______" */
  sentence: string;
  /** The correct word for the blank */
  answer: string;
  /** Four options including the answer (order will be shuffled at runtime) */
  options: string[];
  /** Chinese explanation of why the answer fits (grammar + collocation) */
  explanation: string;
};

export type SeedWord = {
  word: string;
  phoneticUK: string;
  phoneticUS: string;
  /** e.g. "n.", "v.", "adj." — multiple allowed like "v. & n." */
  pos: string;
  /** Chinese definition(s), separated by "；" */
  meaning: string;
  /** Root/affix breakdown, e.g. "trans-(横跨) + mit(送) + -ing" */
  roots: string;
  /** Memory hook in Chinese, one or two sentences */
  mnemonic: string;
  exampleEn: string;
  exampleZh: string;
  cloze: SeedCloze;
};
