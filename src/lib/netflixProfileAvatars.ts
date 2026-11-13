export type ProfileAvatarGroup = {
  title: string;
  images: { name: string; url: string }[];
};

const imageGroups: [string, string[]][] = [
  ["Larva Island", [
    "https://occ-0-1068-92.1.nflxso.net/art/7e42b/a4dda998d8c9038fef5f89983ac4b3d03067e42b.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d3ee4/c1fe9f18069828833b31e5a7783d8dbf8ded3ee4.png",
    "https://occ-0-1068-92.1.nflxso.net/art/fb832/670db96ba20cdab77ea41313e803cf2793bfb832.png",
    "https://occ-0-1068-92.1.nflxso.net/art/8bb01/5b2d6cc1f9a325effb063e0b2a8d5e578b98bb01.png",
    "https://occ-0-1068-92.1.nflxso.net/art/2e570/a95698cc3685254fd34a864aa8611da0c7b2e570.png",
    "https://occ-0-1068-92.1.nflxso.net/art/6f387/a018a55084b52ae183f2b35c7e8165fa0036f387.png",
    "https://occ-0-1068-92.1.nflxso.net/art/c20ac/06694a4315a15d028bc46ddb27df9f962aac20ac.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d3bd4/98b48b004a2882f1dc3e9f12167304d6417d3bd4.png",
    "https://occ-0-1068-92.1.nflxso.net/art/77000/8eacdbe6e057ea859b9016979d238b7947677000.png",
  ]],
  ["The Dragon Prince", [
    "https://occ-0-1068-92.1.nflxso.net/art/29a66/dc440cb46d122d7762c0c8ed91faa69023729a66.png",
    "https://occ-0-1068-92.1.nflxso.net/art/c5dfd/37ba2b17461d3f5647d09a4ccefe3612d00c5dfd.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e34fe/bc9fe71c905530afb6c76f3686156858781e34fe.png",
    "https://occ-0-1068-92.1.nflxso.net/art/b9614/d98bc4917c6559f6b04024d28fb893e5c85b9614.png",
    "https://occ-0-1068-92.1.nflxso.net/art/c4bf0/fed0a466e69d5aa1709fac889422bafe667c4bf0.png",
    "https://occ-0-1068-92.1.nflxso.net/art/0ca15/4e6d9487d0811b8feb5f82265391e122ef80ca15.png",
    "https://occ-0-1068-92.1.nflxso.net/art/fee35/a85d2cfc6ea7d30892a3ead5ac3a363c957fee35.png",
    "https://occ-0-1068-92.1.nflxso.net/art/b3856/2b566d4d55a6b1a8ff7b57dfc72a2623598b3856.png",
    "https://occ-0-1068-92.1.nflxso.net/art/33a42/ff2dc012997b604a7eae1c0aaa813d7769c33a42.png",
    "https://occ-0-1068-92.1.nflxso.net/art/c1821/8861c9abc57ac43116c07898933c4a855b4c1821.png",
    "https://occ-0-1068-92.1.nflxso.net/art/79909/ddef337e549958fd4d371cfc03e1073306679909.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d7ccb/a93e3a8dcb1346096974ebdd866fba99782d7ccb.png",
  ]],
  ["Trollhunters: Tales of Arcadia", [
    "https://occ-0-1068-92.1.nflxso.net/art/40532/88a9a580cedd50c59e601cffc3b1a14ae6d40532.png",
    "https://occ-0-1068-92.1.nflxso.net/art/93d5f/86deed591423b5c52d5d93952c22a40245893d5f.png",
    "https://occ-0-1068-92.1.nflxso.net/art/9cea1/8b683bc97d7a5464c3a3b70a5e8bcfd7b0d9cea1.png",
    "https://occ-0-1068-92.1.nflxso.net/art/b59e6/0330e6c2b4732179822183690de4d153836b59e6.png",
    "https://occ-0-1068-92.1.nflxso.net/art/85ca9/79b07958e72c796a12eceba7832dc8e3bae85ca9.png",
    "https://occ-0-1068-92.1.nflxso.net/art/7bfdc/efa7f1144945f1241c3d1175a2e0f4db3e47bfdc.png",
    "https://occ-0-1068-92.1.nflxso.net/art/5bfac/d64023819f64ebaebde1e512dfdae91da715bfac.png",
    "https://occ-0-1068-92.1.nflxso.net/art/61f5d/01061fb4d87a0e4067de75e530485e9aaaf61f5d.png",
  ]],
  ["Money Heist", [
    "https://occ-0-1068-92.1.nflxso.net/art/b56ca/a89ed6b162d3c5916a1b38ea4dac7812afcb56ca.png",
    "https://occ-0-1068-92.1.nflxso.net/art/77860/308f1382dc4768e75e367c79c3290db8bf477860.png",
    "https://occ-0-1068-92.1.nflxso.net/art/f4957/025e9706e35b97ceff4ab343ef1e0ab5ee0f4957.png",
    "https://occ-0-1068-92.1.nflxso.net/art/debbd/b0b40400d1fc79d3affcba2774454b6cd03debbd.png",
    "https://occ-0-1068-92.1.nflxso.net/art/92da5/31687dea129fb21a578977565077d44b0ca92da5.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d375a/cd7c3adcae81f63b7c4db4fc0f36c007de0d375a.png",
    "https://occ-0-1068-92.1.nflxso.net/art/00334/1c203a74958851f413e99b7e68a6d387e3500334.png",
    "https://occ-0-1068-92.1.nflxso.net/art/8e11e/7cafcf32034f4c292574ced3e745a83d0c68e11e.png",
    "https://occ-0-1068-92.1.nflxso.net/art/a8148/3bf2c8889e738213673c1a77803587aedd4a8148.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e6274/381a74c32a8b47b21797c363c544f30a158e6274.png",
  ]],
  ["On My Block", [
    "https://occ-0-1068-92.1.nflxso.net/art/f294f/adbca0fca1d16c8cd391460b070b636fdd7f294f.png",
    "https://occ-0-1068-92.1.nflxso.net/art/4901f/61f5e8c15e059df392e3525cd11dfe230244901f.png",
    "https://occ-0-1068-92.1.nflxso.net/art/0d577/ce2aeffa1b251bfbea4ffad4edefa72580b0d577.png",
    "https://occ-0-1068-92.1.nflxso.net/art/42aad/29629e588a2531fcc46f0f402ef085770d342aad.png",
    "https://occ-0-1068-92.1.nflxso.net/art/03f52/2204e03b41f45ab7776a7d41e0dce83a21403f52.png",
    "https://occ-0-1068-92.1.nflxso.net/art/250a0/6980956ae6150a0697586505546be9ad377250a0.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e8884/37f14da289f5ddf35dea49304da53478bcee8884.png",
  ]],
  ["The Boss Baby: Back in Business", [
    "https://occ-0-1068-92.1.nflxso.net/art/bd101/13f2c19021f246197411907a29a95cbc8fabd101.png",
    "https://occ-0-1068-92.1.nflxso.net/art/8bf85/07e9babc78254f0fdece999e1da4c29e0e38bf85.png",
    "https://occ-0-1068-92.1.nflxso.net/art/69d82/a1c787434774aa3c08c0f8abb7bb1167cd769d82.png",
    "https://occ-0-1068-92.1.nflxso.net/art/3b5ba/a2ace44b2f090cb92cc7d7be089faa3e6943b5ba.png",
    "https://occ-0-1068-92.1.nflxso.net/art/433a7/73acfaa38672fedd0d1a461d4832e9a2821433a7.png",
    "https://occ-0-1068-92.1.nflxso.net/art/2afa0/17d134a5c215f185c9c0b9759e455aeb8b52afa0.png",
    "https://occ-0-1068-92.1.nflxso.net/art/19a14/a44f2db18adfb273231c3157e33cc9f0f9d19a14.png",
    "https://occ-0-1068-92.1.nflxso.net/art/631d9/5e3f3f8dd9ca520c92d2b3dd23ec9737203631d9.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d0470/6f2c67201ee91a0aec8c5d639809fbc3d0bd0470.png",
    "https://occ-0-1068-92.1.nflxso.net/art/fc42e/f13a5f3e3ec86ff9ae56ff754a2caccaab6fc42e.png",
    "https://occ-0-1068-92.1.nflxso.net/art/a0656/d5537952c65f1f6c4e447f7d52484b0d00ca0656.png",
  ]],
  ["Lost in Space", [
    "https://occ-0-1068-92.1.nflxso.net/art/5474f/5375e5c8f4c973c26c6b0124f4f3cfd07085474f.png",
    "https://occ-0-1068-92.1.nflxso.net/art/8ffcd/6a8becc1e21ffaf4ebccee7fa488376b7718ffcd.png",
    "https://occ-0-1068-92.1.nflxso.net/art/16445/a33cbd6103f53a0cc82d584dd6dd8b06a9616445.png",
    "https://occ-0-1068-92.1.nflxso.net/art/60542/7f2e09e397ea7a81c498a804a878c3cd62360542.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d7843/eaec8f15795746d97d1cf39dcd81bad2bc9d7843.png",
    "https://occ-0-1068-92.1.nflxso.net/art/41e41/b4be26d5a621cc8554b9de07d464b99f8ff41e41.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d2380/c742a8745f4ee7803e37094a7f5b2236e92d2380.png",
    "https://occ-0-1068-92.1.nflxso.net/art/2d212/690a8f9ebe7f06341f356676d11b050e4cf2d212.png",
    "https://occ-0-1068-92.1.nflxso.net/art/3dea4/8a4549edf9f049ee41c1de9cfda273ab7d23dea4.png",
  ]],
  ["BoJack Horseman", [
    "https://occ-0-1068-92.1.nflxso.net/art/c7605/54c5351f5834c88f359014ed756f5d7a49ac7605.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e289c/94a6a070c887011e5b6658fddebd7a25f3de289c.png",
    "https://occ-0-1068-92.1.nflxso.net/art/90a1b/d98803e05bf408c6dfedbc719a7ca28056e90a1b.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e8bfe/2c29fe19ca84a9988985e685af68f89c38fe8bfe.png",
    "https://occ-0-1068-92.1.nflxso.net/art/441d5/d6cc08e17e7e8d1364f8334ff3fffe0ebc5441d5.png",
  ]],
  ["Black Mirror", [
    "https://occ-0-1068-92.1.nflxso.net/art/c2f7c/cdee18c63c471c600858d0c06b5d61da29ac2f7c.png",
    "https://occ-0-1068-92.1.nflxso.net/art/7a4ef/459f88a156787af739866a00f11b54145887a4ef.png",
    "https://occ-0-1068-92.1.nflxso.net/art/38671/33700acc1f953fa9b0efd133ac571e4b3bd38671.png",
    "https://occ-0-1068-92.1.nflxso.net/art/59994/9deb6e824ea38c79ad576aa71bcb4cc9b8259994.png",
    "https://occ-0-1068-92.1.nflxso.net/art/22299/fc6d6894a4882f1b68a442c5cfbae27267f22299.png",
    "https://occ-0-1068-92.1.nflxso.net/art/36294/c20cc977272fe1f5ecd17723cb49a8ec1ad36294.png",
    "https://occ-0-1068-92.1.nflxso.net/art/43c8a/ed02012227e85bf9dfd0acd5445d37730ff43c8a.png",
  ]],
  ["Stranger Things", [
    "https://occ-0-1068-92.1.nflxso.net/art/5e350/99d8a4f741a9f042c71a6d2f5017f39f6f35e350.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e3d74/51f1bb3884e110978ccc3e5de2dd225f026e3d74.png",
    "https://occ-0-1068-92.1.nflxso.net/art/6c88d/bc78494ef8abbf1da94385a2de1f728a3736c88d.png",
    "https://occ-0-1068-92.1.nflxso.net/art/7ebe6/52c85fdd3138b97853f0d3d2fa90243a5cf7ebe6.png",
    "https://occ-0-1068-92.1.nflxso.net/art/6414c/462e030d0b375b7837d83973ee5938ed3bd6414.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d1585/3daf815cc1882a08f8d1fb797b6fc4f12cbd1585.png",
    "https://occ-0-1068-92.1.nflxso.net/art/20537/9236ff7c9c76e45ecd80fea61d571b2eefc20537.png",
    "https://occ-0-1068-92.1.nflxso.net/art/df064/e84f857b3eca3a22437cfb66220f83402ecdf064.png",
    "https://occ-0-1068-92.1.nflxso.net/art/f46fa/688b1b5e6fecd6e896558cc9058222eb6aff46fa.png",
    "https://occ-0-1068-92.1.nflxso.net/art/d6c54/3ed50107615d348b72834bf775071debb5dd6c54.png",
    "https://occ-0-1068-92.1.nflxso.net/art/2fcad/fec1d365fc2be7531c9e2292dd0fbac6b092fcad.png",
    "https://occ-0-1068-92.1.nflxso.net/art/2d812/f1b81abe1f7621f96ccbefb9fd59d2ccba62d812.png",
    "https://occ-0-1068-92.1.nflxso.net/art/8e4a1/e09960ca28890c05b568522d680486b4bbe8e4a1.png",
    "https://occ-0-1068-92.1.nflxso.net/art/def27/3fe400cfc5e5050abbdca3a9ca994d2e73fdef27.png",
    "https://occ-0-1068-92.1.nflxso.net/art/40662/df5c16038a745f2b4a36acf4904b8f6abfc40662.png",
    "https://occ-0-1068-92.1.nflxso.net/art/3e8ea/64fd2f5c0fbb5e0c5348f3947e5fd6b762e3e8ea.png",
  ]],
  ["Big Mouth", [
    "https://occ-0-1068-92.1.nflxso.net/art/79685/dae497e4be89a70a6190bd69cd3e3764beb79685.png",
    "https://occ-0-1068-92.1.nflxso.net/art/b0446/64712043f61dee5014dd31595a695b5e40bb0446.png",
    "https://occ-0-1068-92.1.nflxso.net/art/e5a29/dde5272c0126062e8f7673dd2abab4d97e3e5a29.png",
    "https://occ-0-1068-92.1.nflxso.net/art/cd0ba/9a27a31fa98a49c6bc8c090b0c9134a4f2dcd0ba.png",
    "https://occ-0-1068-92.1.nflxso.net/art/b18c8/f129b7b2aa6987253f81fa716875e8006e3b18c8.png",
    "https://occ-0-1068-92.1.nflxso.net/art/a1e2e/8df363033e55d299a5472731245fc9b8548a1e2e.png",
    "https://occ-0-1068-92.1.nflxso.net/art/104bb/b03cce661372bfbc175b19c16e7549e2403104bb.png",
    "https://occ-0-1068-92.1.nflxso.net/art/614f0/2ec4f3777f897f9a231a16788f278865d30614f0.png",
    "https://occ-0-1068-92.1.nflxso.net/art/fd14d/fd0eb7f7db42dba1e22e92d9198ce9c53c1fd14d.png",
  ]],
];

const avatarDirectories: Record<string, string> = {
  "BoJack Horseman": "Bojack Horseman",
  "The Boss Baby: Back in Business": "The Boss Baby Back in Business",
  "Trollhunters: Tales of Arcadia": "Troll Hunters Tales of Arcadia",
};

const webAvatarGroups: [string, string, [number, number][]][] = [
  ["Alice in Borderland", "Alice in border land", [[12, 6], [13, 6]]],
  ["Arcane", "arcane", [[4, 6]]],
  ["Avatar: The Last Airbender", "Avatar the last air bender", [[5, 6]]],
  ["Cobra Kai", "Cobra Kai", [[10, 6], [11, 5]]],
  ["One Piece", "One piece", [[8, 6], [9, 6]]],
  ["Squid Game", "squid game", [[2, 6], [3, 6]]],
  ["The Witcher", "the witcher", [[1, 6]]],
  ["Wednesday", "wednesday", [[6, 6], [7, 6]]],
];

const localShowAvatarGroups: [string, string, string[]][] = [
  [
    "Breaking Bad",
    "breaking bad",
    [
      "BCS_S4_Gustavo_Fring.webp",
      "images.webp",
      "images__1_.webp",
      "images__2_.webp",
      "images__3_.webp",
      "images__4_.webp",
      "images__5_.webp",
      "images__7_.webp",
    ],
  ],
  [
    "The Rookie",
    "The rookei",
    [
      "Angela_Lopez.webp",
      "images_a.webp",
      "images_b.webp",
      "images_c.webp",
      "JohnNolan.webp",
      "LucyChen.webp",
      "nick_armstrong.webp",
      "Tamara.webp",
      "TimBradford.webp",
      "Wade.webp",
    ],
  ],
];

const avatarPopularityOrder = [
  "Squid Game",
  "Stranger Things",
  "Breaking Bad",
  "Wednesday",
  "Money Heist",
  "The Rookie",
  "Black Mirror",
  "The Witcher",
  "One Piece",
  "Arcane",
  "Avatar: The Last Airbender",
  "Cobra Kai",
  "Fallout",
  "Invincible",
  "BoJack Horseman",
  "Alice in Borderland",
  "Lost in Space",
  "Big Mouth",
  "The Dragon Prince",
  "On My Block",
  "The Boss Baby: Back in Business",
  "Trollhunters: Tales of Arcadia",
  "Larva Island",
];

export const SHOW_PROFILE_AVATAR_GROUPS: ProfileAvatarGroup[] = localShowAvatarGroups.map(
  ([title, directory, filenames]) => ({
    title,
    images: filenames.map((filename, index) => ({
      name: `${title} ${filename.replace(/\.webp$/i, "").replace(/[_]+/g, " ") || index + 1}`,
      url: `/webp/webp/${encodeURIComponent(directory)}/${encodeURIComponent(filename)}`,
    })),
  }),
);

export const NETFLIX_PROFILE_AVATAR_GROUPS: ProfileAvatarGroup[] = [
  ...imageGroups.map(
  ([title, urls]) => {
    const directory = avatarDirectories[title] ?? title;

    return {
      title,
      images: urls.map((_, index) => {
        const filename = `${directory} ${String(index + 1).padStart(2, "0")}.png`;
        const url = `/netflix-avatars-main/${encodeURIComponent(directory)}/${encodeURIComponent(filename)}`;

        return { name: `${title} ${String(index + 1).padStart(2, "0")}`, url };
      }),
    };
  },
  ),
  ...webAvatarGroups.map(([title, directory, batches]) => ({
    title,
    images: batches.flatMap(([set, count]) =>
      Array.from({ length: count }, (_, index) => {
        const filename = `set${String(set).padStart(2, "0")}_avatar${String(index + 1).padStart(2, "0")}.webp`;
        const url = `/avatars_web/${encodeURIComponent(directory)}/${filename}`;

        return { name: `${title} ${String(set).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`, url };
      }),
    ),
  })),
  ...SHOW_PROFILE_AVATAR_GROUPS,
  ...([
    ["Fallout", "fallout", 7],
    ["Invincible", "invincible", 10],
  ] as [string, string, number][]).map(([title, prefix, count]) => ({
    title,
    images: Array.from({ length: count }, (_, index) => {
      const number = String(index + 1).padStart(2, "0");
      return {
        name: `${title} ${number}`,
        url: `/avatars_web/${prefix}_${number}.png`,
      };
    }),
  })),
].sort(
  (first, second) =>
    avatarPopularityOrder.indexOf(first.title) - avatarPopularityOrder.indexOf(second.title),
);
