const paragraphs = [
  '早晨，书店的窗子开着。阳光照在木地板上，靠门的风铃偶尔响一下。',
  '阿岚把昨天借来的书放在桌上，翻到夹着银杏叶的一页。她记得故事就停在这里。',
  '书里的人正沿着一条小河走。河水很浅，石头在水底闪着光，像谁洒了一把碎玻璃。',
  '她换了个靠窗的位置。风吹动书页，窗外有人推着自行车慢慢经过。',
  '到了中午，店主把一壶茶留在桌角。阿岚抬起头才发现，街上的影子已经短了一截。',
  '她把那片银杏叶往后一夹，想着下次回来，还能从听到河水声的地方读起。'
];

export const practiceBook = {
  id:'bookhere-practice', title:'窗边的书店', author:'此书', format:'练习', addedAt:'2026-01-01',
  chapters:[{ title:'一间安静的书店', blocks:[...paragraphs,...paragraphs,...paragraphs].map(text=>({ text })) }]
};
