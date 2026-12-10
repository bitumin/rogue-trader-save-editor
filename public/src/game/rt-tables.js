// Hard-coded Rogue Trader progression data: archetypes (career paths), the
// character creation selections and the Forge World augment table.
//
// These tables mirror the desktop editor one to one (W40KRTArchetype.cs,
// W40KRTCharacterSelection.cs, W40KRTForgeWorldAugments.cs); every GUID is a
// blueprint id of the game and must stay exactly as it is. Everything exported
// here is deeply frozen. Behaviour that the desktop editor attached to an
// option as a callback is expressed as an `effect` tag that
// `progression.js` interprets.

/**
 * @typedef {object} AutomaticFeat
 * @property {string} id feature blueprint granted automatically
 * @property {number} level rank of the career path at which it is granted
 */

/**
 * @typedef {object} Archetype
 * @property {string} name
 * @property {string} careerPathId blueprint of the career path feature
 * @property {string} selectionId blueprint of the feature that marks the choice of this career
 * @property {readonly string[]} keystoneAbilityIds features granted at rank 1
 * @property {readonly AutomaticFeat[]} automaticFeats
 * @property {'overseer' | null} downgrade extra clean-up when the path is lost (see progression.js)
 */

/**
 * @typedef {object} ArchetypeTier
 * @property {string} name
 * @property {number} level character level at which the tier starts
 * @property {number} masteryLevel last character level of the tier
 * @property {string} selectionId blueprint of the selection that picks a career of this tier ('' when unknown)
 * @property {readonly Archetype[]} types
 * @property {readonly AutomaticFeat[]} automaticFeats granted by every career of the tier
 * @property {readonly { id: string, name: string }[]} selectionOptions
 * @property {readonly string[]} blueprints every blueprint id that belongs to the tier
 */

/**
 * @typedef {object} SelectionOption
 * @property {string} id feature blueprint stored as the selection's `Feature`
 * @property {string} name
 * @property {string | null} subSelectionId selection that this option unlocks
 * @property {readonly string[]} feats features granted together with the option
 * @property {'psyRating' | 'deathSentence' | 'forgeWorldAugment' | null} effect
 * @property {string} [item] Forge World only: blueprint of the augment item
 * @property {string} [effectFeature] Forge World only: feature the equipped augment applies
 */

/**
 * @typedef {object} CharacterSelection
 * @property {string} name
 * @property {number} level always 0: these are character creation choices
 * @property {string} selectionId blueprint stored as the selection's `Selection`
 * @property {readonly SelectionOption[]} options
 */

function deepFreeze(value) {
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const key of Object.keys(value)) deepFreeze(value[key]);
    }
    return value;
}

const auto = (id, level) => ({ id, level });

const archetype = (name, careerPathId, selectionId, keystoneAbilityIds, automaticFeats = [], downgrade = null) =>
    ({ name, careerPathId, selectionId, keystoneAbilityIds, automaticFeats, downgrade });

function tier(name, level, masteryLevel, selectionId, types, automaticFeats = []) {
    const blueprints = new Set();
    for (const type of types) {
        blueprints.add(type.selectionId);
        blueprints.add(type.careerPathId);
        for (const id of type.keystoneAbilityIds) blueprints.add(id);
    }
    for (const feat of automaticFeats) blueprints.add(feat.id);
    return deepFreeze({
        name,
        level,
        masteryLevel,
        selectionId,
        types,
        automaticFeats,
        selectionOptions: types.map(type => ({ id: type.selectionId, name: type.name })),
        blueprints: [...blueprints],
    });
}

const option = (id, name, { subSelectionId = null, feats = [], effect = null } = {}) =>
    ({ id, name, subSelectionId, feats, effect });

const selection = (name, selectionId, options) => deepFreeze({ name, level: 0, selectionId, options });

// ---------------------------------------------------------------------------
// Archetypes
// ---------------------------------------------------------------------------

const Tier1 = tier('Tier 1', 1, 15, 'f889a299ac7746cfb9b59438fc79018e', [
    archetype('Officer', '33725d84e95e4323ac46d8fbf899b250', '93d2b8c0a10d4cd0a20a897124cbf3e5', ['a5a17fc75f8a45279a39a7b40c1f86f6'], [
        auto('2c6018eaf7c2413cbeac6f946fc5ad2d', 1), // Ascension
        auto('f3bbf338354744a399d0fe19e0902112', 3), // Bring it down
        auto('0ba4fa6cdd634bd0ac85888ba9ab78a2', 4), // Ultimate
    ]),
    archetype('Soldier', '06f4f78a9c1a472b85cd79a9a142153d', '567936698f674003bba05fa02e7130ae', ['7a76af1ef02c4699b62db147e2b9a172'], [
        auto('7354c0ae9bf84c49adf82f95c05d4d5c', 1), // Ascension
        auto('8638221f9caf46649cefcbd7574804d1', 3), // Revel in slaughter
        auto('618bd712c61d4b2d89e55ecf5f3a6348', 4), // Ultimate
    ]),
    archetype('Operative', '1529e5a0e7844bf3bb8d0cc0501264d4', '81c325968f774360a61536404a57c2ec', ['6cfd9b9830ea403db07a816843a8e39a'], [
        auto('5dc9e4fdc7284b6e8de76f421dd28f5e', 1), // Ascension
        auto('fbdba5fe2a264c25bada29aecd64049a', 3), // Expose Armor
        auto('264e8fc120fc4cdda336d31ddc0c15f7', 4), // Ultimate
    ]),
    archetype('Warrior', '974496d72fbe4329b438ee15cf004bd2', '3a9169d7ece94faf86b53298067a5b4c', ['6a4310c9966946a3b82ed7acc94464da'], [
        auto('a2ff69ee11a348b59f754bab649fc6a3', 1), // Ascension
        auto('92193f4629c84812825841ae1b01d1da', 3), // Endure
        auto('2ee6f62308474fd7b765a08467eb5ae6', 4), // Ultimate
    ]),
    archetype('Bladedancer', 'dd6948ee596346a69733d0bb107c2f42', '1c12ab2cda9e46e49253a425e29733a5', ['de2fa09b36314b2dafe09c3e8354d214'], [
        auto('1cf0a934f1364670ba2679bf42fc2afd', 1), // Ascension
        auto('c3d6e29e74e440a79cb243e4e93e0501', 3), // Death from above
        auto('916fcf40f9cc410f9b0a810516089207', 4), // Ultimate
    ]),
]);

const Tier2 = tier('Tier 2', 16, 35, '', [
    archetype('Assassin', '7b90955673a54136be9c11743943fdfe', '581aa8140e924692be2f0bbd8a932807', ['74a1e39f3d0c4cab828d49d4acd54851'], [
        auto('2f902b540fb74633a0b733eb8f114159', 4), // Ultimate
    ]),
    archetype('Vanguard', 'fec9cd09f11b4615b7a17f441350d2d4', '710efd77331d4c5493905c71171f13a0', ['fc83a8ac57e54db59c3bb70083dc385c'], [
        auto('b08271b1055b4c30b9e0c463616ced8d', 4), // Ultimate
    ]),
    archetype('Bounty Hunter', '6f276e8a8e2c4a548504ae39d2a7f22a', '2f83a8e27f4c4e1ea730688eb044973f', ['802d21391d2f4573bfff126023df39bb'], [
        auto('57780ad000bb4283a4eb8796b357b963', 4), // Ultimate
    ]),
    archetype('Master Tactician', '604fa184d7d944c8ae5965f9700782b5', '68de11ce354f46058be9b048d2da2103', ['7989c6e3109841329aee9e4546138395', 'b669fe2c03a240fca1b3b2429ca87414'], [
        auto('874c1ff6e51945a0ae4d4e33f3dc1b49', 4), // Ultimate
    ]),
    archetype('Grand Strategist', 'a31b390cabe7464fbfd0e1ba53c4112f', 'ab66d7e093a84a0daaec8bee98a12ddf', ['e4e45f74936c4740b7bc03013f6991ba'], [
        auto('afece68fac504e339ffefed3da8e5dc6', 4), // Ultimate
    ]),
    archetype('Arch-Militant', '651684417def4c258c72ba91f481b817', '63125df1390b45ac9cc6b2e0e777e9c2', ['7f7d109653f24774939f758d094b8812'], [
        auto('ad31784e7ced47a394736d4aeb4ec745', 4), // Ultimate
    ]),
    archetype('Executioner', 'd6c0498a227040c891e4e2703eb55c13', '3e5f2be4dce140ab91343cee8ded6d2e', [
        '4f04773685be45c29927c6740ccf64d8', // Executioner_Keystone_Passive1_Feature, Forced Repentance
        '47f5b3809fba409b9d27611ef0a77cd3', // Executioner_Keystone_Passive2_Feature, Scourging Strikes
        '5c06542194b74ecc922b92f3543703d2' // Executioner_Keystone_Active_Feature, Where It Hurts
    ], [
        auto('e5874ecd259b4878bc71239c281c17e4', 4), // Ultimate
    ]),
    archetype('Overseer', '21b0fc8cfbe940ecbef0114d5d27b44a', 'bf826b7565cf4363bcca587a03b3ac4b', [
        '79d7b9273feb4554b09c82f69c0b62d6', // Mastiff
        '9afe9cd1f46748fd8ffbc960b61744da', // Eagle
        '29b296e0153241f3aca55b7c4d50cec0', // Raven
        'dc7ce6fdeb964544b613e749c2610623', // Servoskull
    ], [
        auto('0cded06c29174502823f0f52154d8162', 1), // Reactivate
        auto('616f42e2f9a842f191fdeca28d1bbf0d', 1), // Mastiff: Battle mode: Standby
        auto('5955723361094eada17c84c6c9f84476', 1), // Mastiff: Protect
        auto('078bea05041540fa87a53b93d639f243', 1), // Mastiff: Apprehend
        auto('469ab777f2284aa18e1d242db2f9cc64', 1), // Mastiff: The Null Directive
        auto('bf9f7a1559664c17b3ac5565c4771f06', 1), // Raven: Purification Discharge
        auto('781021a32fd04104a523a33d986f1bee', 1), // Raven: Relocate
        auto('0345824c4a104cca9438f871bcfff0c7', 1), // Raven: Warp Relay
        auto('90622e48744a474e91770f71359dae9b', 1), // Raven: The Null Directive
        auto('b2779133cc324256b3663dcbc5d9c377', 1), // Servoskull: Extrapolation
        auto('57e2562dac5c40268e27f87317f008d0', 1), // Servoskull: Relocation
        auto('a62ff7d3719640d0b5f23976cbb9544f', 1), // Servoskull: The Null Directive
        auto('98362e16cc3a4e7f9ce63039186c2b23', 1), // Eagle: Obstruct Vision
        auto('71bb3db5c0bd4fed938e8cfc01968f7b', 1), // Eagle: Soar!
        auto('9c71981e5f6846ac994916c480331f82', 1), // Eagle: Winged Aegis
        auto('0bff20e811334914a23cc29d3682da94', 1), // Eagle: The Null Directive
        auto('67bed913aca646fca8bef97d7cc0648f', 4), // Ultimate
    ], 'overseer'),
    archetype('Overseer (Solomorne)', 'f95e3d9a049345ec918926f092ec67e2', 'bf826b7565cf4363bcca587a03b3ac4b', ['b83f88696cd848f894dc01e5ad0d0d1b'], [
        auto('0cded06c29174502823f0f52154d8162', 1), // Reactivate
        auto('469ab777f2284aa18e1d242db2f9cc64', 1), // The Null Directive
        auto('616f42e2f9a842f191fdeca28d1bbf0d', 1), // Mastiff: Battle mode: Standby
        auto('5955723361094eada17c84c6c9f84476', 1), // Mastiff: Protect
        auto('078bea05041540fa87a53b93d639f243', 1), // Mastiff: Apprehend
        auto('67bed913aca646fca8bef97d7cc0648f', 4), // Ultimate
    ], 'overseer'),
], [
    auto('064ce50cc4fa448a9e4c71c874301309', 5), // APIncreaseLevel20
]);

const Tier3 = tier('Tier 3', 36, Number.MAX_SAFE_INTEGER, '', [
    archetype('Exemplar', 'bcefe9c41c7841c9a99b1dbac1793025', '', ['']),
], [
    auto('cda4f66b6766449392e152543e23c4b1', 10), // APIncreaseLevel10Ascension
    auto('3eec38c890834d1ba7e396c832230099', 20), // APIncreaseLevel20Ascension
]);

/** Career paths available from level 1. @type {ArchetypeTier} */
export const ARCHETYPE_TIER1 = Tier1;
/** Career paths available from level 16. @type {ArchetypeTier} */
export const ARCHETYPE_TIER2 = Tier2;
/** The Exemplar path, from level 36. @type {ArchetypeTier} */
export const ARCHETYPE_TIER3 = Tier3;
/** All tiers, lowest first. @type {readonly ArchetypeTier[]} */
export const ARCHETYPE_TIERS = Object.freeze([Tier1, Tier2, Tier3]);

/** Whether a blueprint (career path, career selection, keystone or tier feat) belongs to a tier. */
export function tierHas(tier, blueprint) {
    return typeof blueprint === 'string' && tier.blueprints.includes(blueprint);
}

/** The archetype of a tier by its selection feature or its career path blueprint. @returns {Archetype | undefined} */
export function findArchetype(tier, id) {
    return tier.types.find(type => type.selectionId === id || type.careerPathId === id);
}

/**
 * Character level of a selection that was made at rank `level` of `path`:
 * ranks of a career path count from the level its tier starts at.
 */
export function actualLevel(path, level) {
    for (const tier of ARCHETYPE_TIERS) {
        if (tierHas(tier, path)) return tier.level + level - 1;
    }
    return level;
}

/** Blueprints a character can only own above the given character level. @returns {string[]} */
export function blueprintsHigherThan(level) {
    const tierFeats = tier => [
        ...tier.automaticFeats,
        ...tier.types.flatMap(type => type.automaticFeats),
    ];
    return [
        ...ARCHETYPE_TIERS.filter(tier => tier.level > level).flatMap(tier => tier.blueprints),
        ...ARCHETYPE_TIERS.filter(tier => tier.masteryLevel > level).flatMap(tier => tier.types.map(type => type.careerPathId)),
        ...tierFeats(Tier1).filter(feat => feat.level > level).map(feat => feat.id),
        ...tierFeats(Tier2).filter(feat => Tier2.level + feat.level - 1 > level).map(feat => feat.id),
        ...tierFeats(Tier3).filter(feat => Tier3.level + feat.level - 1 > level).map(feat => feat.id),
    ];
}

// ---------------------------------------------------------------------------
// Forge World augments
// ---------------------------------------------------------------------------

/**
 * A Forge World character picks one augment at creation. The game stores the
 * choice as a selection, equips a non-removable augment item in a dedicated
 * body slot and lets the item apply three features to its wielder.
 */
export const FORGE_WORLD = deepFreeze({
    /** Homeworld option that unlocks the augment selection. */
    homeworld: '6ba65fc6da1e40cf929d922f5b021a52',
    /** The augment selection. */
    selection: '38a36879cbe44b9d982a9014cf9e29ed',
    /** Key of the body's augment slot that holds the item. */
    slot: '1ec46a6594cf4377a1eaef6525df7b42',
    /** Feature every equipped Forge World augment applies. */
    equipped: '77f907f993554283a083f2241cb2d9ad',
    /** Second feature every equipped Forge World augment applies. */
    metallicization: '9ab5246290b8436fb74cf272b2efc8c7',
    /** `grant` is the selection feature, `item` the augment item, `effect` the feature the item applies. */
    options: [
        { grant: '06a6304a4bb64df39f03319ca284de40', item: '9574a2028a5640b181202068c88759f8', effect: '96fd88d5d1fe4ba1a35746cde88aaf3c', name: 'Analytics System' },
        { grant: '49572d6dd2064c718231d60b31abf3f4', item: 'b986d0399c6e4165a43596b8101abf8c', effect: 'eda2be0dda7841ce9cce6186ef6e0ce1', name: 'Locomotion System' },
        { grant: '84c50690d9b84dadb77adba474a90ead', item: 'ada7f3aa826a411d97fe3715e9c33cf5', effect: '08d6f8a4ebe143fe995582bb5c02072b', name: 'Subdermal Armour' },
    ],
});

/**
 * Older editor builds stored the augment's effect feature as the selected
 * feature; this maps it back to the selection option. Other ids pass through.
 */
export function canonicalForgeWorldChoice(id) {
    return FORGE_WORLD.options.find(entry => entry.effect === id)?.grant ?? id;
}

// ---------------------------------------------------------------------------
// Character creation selections
// ---------------------------------------------------------------------------

/** Ability the Castigator arbitrator receives ("Death Sentence"). */
export const ARBITRATOR_DEATH_SENTENCE_ABILITY = '6a4c3b65dff840e0aab5966ffe8aa7ba';

/** The nine characteristics an attribute selection can advance. @type {readonly SelectionOption[]} */
export const ALL_ATTRIBUTES = deepFreeze([
    option('3ea34afcda634bcebb7bf42882374418', 'Weapon Skill'),
    option('ffb8b3b1805e49ad8284a135193a4d1e', 'Ballistic Skill'),
    option('0adb0795441d41759effe618f130d6d9', 'Strength'),
    option('e46b9eb4289e42f7937b8720601a67b8', 'Toughness'),
    option('de083114d03f483ba7d854ac1bfb6009', 'Agility'),
    option('9301177cbed648188ae686c36759f37a', 'Intelligence'),
    option('22649b5ed41d4c07b8f037f5bbfb9cc5', 'Perception'),
    option('4a355bc2ac7040ae85174abac9a38bbf', 'Willpower'),
    option('e17f0bc7e5584678a3c6dfbfb7608f78', 'Fellowship'),
]);

const Homeworld = selection('Homeworld', '10fefb03369d430e88b65aabaf68deac', [
    option('6efb99601c094cbd94d4e6e29dab0970', 'Void born', {
        feats: [
            'aaf4cbeaccf1465b80744848c3b21563', // Fortune
        ],
    }),
    option('e21cd160c88649c39b6c693078c384ef', 'Unknown'),
    option('f41ee79802b04d448daec83dd5e8163f', 'Leira', {
        subSelectionId: 'c45cef90b495464591b2fab45f5dc527',
        feats: [
            '1bd931b93e9d4031bbc25b2e3257b4c6', // Humanity's Finest
        ],
    }),
    option('d7953c4cbf47463090ee3025ef390063', 'Commoragh'),
    option('6ba65fc6da1e40cf929d922f5b021a52', 'Forge World', {
        subSelectionId: '38a36879cbe44b9d982a9014cf9e29ed',
        feats: [
            'f021aa8eaee44268a674a9a9b748395c', // Forged Purpose
        ],
    }),
    option('a6e871aa095f4a1fa813fab77658ab78', 'Craft World'),
    option('5ab7897d0830402ba9809eca3df21d58', 'Death World', {
        feats: [
            '56513668e80d49c1ac337b170b863d45', // Survival Instinct
        ],
    }),
    option('2ef8b22a98c049a5b4f44864c1d1b642', 'Fenris'),
    option('b504a419af314de1ab85c86bc8b54907', 'Fortress World', {
        feats: [
            'bfca260991b94d64adf2a09b1d490254', // Never Stop Shooting
        ],
    }),
    option('442ffe5d7db542b39f1f6f55e254c621', 'Hive World', {
        feats: [
            '33ece001a1ec47c19dca4ddc8435c249', // Strength in Numbers
        ],
    }),
    option('af0650bf35124dd2ae16c87f7d376bdc', 'Imperial World Feudal', {
        subSelectionId: 'c45cef90b495464591b2fab45f5dc527',
        feats: [
            '1bd931b93e9d4031bbc25b2e3257b4c6', // Humanity's Finest
        ],
    }),
    option('927671f69b384423af7c5faa1fa1dbd5', 'Imperial World', {
        subSelectionId: 'c45cef90b495464591b2fab45f5dc527',
        feats: [
            '1bd931b93e9d4031bbc25b2e3257b4c6', // Humanity's Finest
        ],
    }),
]);

const ForgeWorld = selection('Forge World', FORGE_WORLD.selection, FORGE_WORLD.options.map(entry => ({
    ...option(entry.grant, entry.name, { effect: 'forgeWorldAugment' }),
    item: entry.item,
    effectFeature: entry.effect,
})));

const ImperialWorld = selection('Imperial World', 'c45cef90b495464591b2fab45f5dc527', [
    option('c4d908b662184bc9b6d110ef5abba8ba', "Humanity's Finest - Strength"),
    option('7fa71f4f1b954dfe8d76050b76b68b0c', "Humanity's Finest - Toughness"),
    option('8f94867f55864f80a496102bd582b195', "Humanity's Finest - Agility"),
    option('8385693f20824317a76ef4f1331f87bd', "Humanity's Finest - Intelligence"),
    option('0237442f0ba3426aa08a714c0b607497', "Humanity's Finest - Perception"),
    option('b1b7502accb64befa0edd130641a38ff', "Humanity's Finest - Willpower"),
    option('00c996410c2842e88b2380e9982a047f', "Humanity's Finest - Fellowship"),
]);

const Occupation = selection('Occupation', 'ff001e095e7240ac99b40ceb2bdadf0a', [
    option('1518d1434ed646039215da3fdda6b096', 'Sanctioned Psyker', {
        subSelectionId: '912495ad4ffc4c4da72819d2602f7976',
        effect: 'psyRating',
        feats: [
            '511f7b772a894c16a3150236abb8cf0f', // Psy rating 0
            '8ec7af173e174f269460f11528828bb0', // Sanctioned Psyker Feature
        ],
    }),
    option('395a77ff6fd344f5b8b4a0cc0def06dc', 'Unsanctioned Psyker', {
        effect: 'psyRating',
        feats: [
            '511f7b772a894c16a3150236abb8cf0f', // Psy rating 0
            '6b374c5f7d2a48aaa705865971c021ec', // Advice and Guidance
            '57296ed944cf48ca81f0088953b80a36', // Power Conduit
            '6f138a487f0140ee94c171547f982b68', // Thriving in Chaos
            'c074bd8a210743f48cbb536e3c7c677f', // Telepathy
            'b78dfb1ac4984a8298369004019e95d7', // Telepathy > Psychic Scream
            '196d258a786c42e68eb4a468efb0089e', // Divination
            'e98b254ea4db498c81f8e925adf959b5', // Divination > Forewarning
        ],
    }),
    option('a69ab12837ae4bfea6bb56f834892d7f', 'Space Marine', {
        feats: [
            '637bbaf5fb144d739aa3638dab575719', // Innate ability
            '950565a69d144391897cdc0024747755', // Adeptus Astartes Equipment
            'affa5fdded7e404b910b990f5d344a8c', // Adeptus Astartes Equipment
            'e4ca8c3dfa934776a624dfd5e7726374', // Space Marine Immunity
        ],
    }),
    option('4b908491051a4f36b9703b95e048a5a3', 'Astra Militarum Commander', {
        feats: [
            'e6a279ca5979435fbb0d39d9d60d7f8a', // Regimental Tactics
        ],
    }),
    option('00b183680643424abe015263aac81c5b', 'Commissar', {
        feats: [
            'cdbe5dd63fd84f3fb20f37e7ad043f6e', // At All Costs!
        ],
    }),
    option('8fab55c9130a4ae0a745f4fa1674c5df', 'Crime Lord', {
        feats: [
            '881def61ed1e41d183e4d2788059c43a', // Sure-Fire Plan
        ],
    }),
    option('d840a5dc947546e0b4ac939287191fd8', 'Ministorum Priest', {
        feats: [
            '33638b28fa5e49748f4a7a5eed5ec035', // War Hymn
            '171462027afe4bc6be83799f44fa9995', // Ecclesiarchy starting feature
        ],
    }),
    option('962c310fd1664ae996c759e4d11a2d88', 'Navy Officer', {
        feats: [
            '2f973dbd24184ef5bf5240d2512ccf70', // Brace for Impact!
        ],
    }),
    option('06180233245249eea90d222bb1c13f00', 'Noble', {
        feats: [
            'b826d0a5600e44f7b6272750584bfca0', // You. Serve. Me
        ],
    }),
    option('abe45adeb7d7415ca96df8fc6cd1acd2', 'Kabalite Dracon'),
    option('33497e0597e64570bb5cf78b19a95d96', 'Ranger', {
        feats: [
            '48139b5d8510426fa2d07a55f99236f5', // In My Sights
        ],
    }),
    option('8e0cfa654ec24dbbba9e80c27433cc8e', 'Navigator', {
        feats: [
            'e8164ac219f44e69b95de4853569da3b', // Lidless Stare
        ],
    }),
    option('31d25d8b646c454a8fbc17bc8f775c2c', 'Tech Priest'),
    option('b53037d92c984cf3921df309241e48ca', 'Abelard (Navy Officer)', {
        feats: [
            '2f973dbd24184ef5bf5240d2512ccf70', // Brace for Impact!
        ],
    }),
    option('b6962fcc54054af98961dd9a6c0f9e18', 'Argenta (Adepta Sororitas)', {
        feats: [
            '579f6fc6781d49c991e695497b446cf2', // Furious Recital
        ],
    }),
    option('777d9f9c570443b59120e78f2d9dd515', 'Pasqual (Tech-Priest)', {
        feats: [
            '8ebee7c987814cea828d283e424d126a', // Machine Spirit Banishment
            'a01295a67a9a46579e46c3073d6a9aa9', // Machine Spirit Communion
            '41c2a5b622f6407db34536e301695496', // Reject the Flesh 1
        ],
    }),
    option('176a50ee98944e939d3959841e3eb269', 'Heinrix (Sanctioned Psyker)', {
        feats: [
            '7d7c81b2c0d641adb6c0e0df60c2ed11', // Biomancy
            '3156e8c03317444fb5a3097d408273d1', // Biomancy > Iron Arm
        ],
    }),
    option('aa932c209cdd43c9bb749d5380fc126e', 'Jae (Cold Trader)', {
        feats: [
            '8689a226a7bf44f7ad3dd26b9704c1b6', // Cold Trader's Acumen
            '752f9336807a42028c464584585a17e4', // Gunslinger
            '365ad1a4ef1b4a47be74509c33b2be3b', // Aeldari Weapon Proficiency
            'b5fe044e47604f47bf99ebd14440b579', // Drukhari Weapon Proficiency
            '1b26e486d9974b9ca26d055413fb3e01', // Dual-Weapon Combat
        ],
    }),
    option('9b090810169e4a42b22afd5995d3720d', 'Death Cult Assassin', {
        feats: [
            '6d4c042a5a71482d87c6087fb0a3a245', // Raining Blood
        ],
    }),
    option('8ca6cc2ee71748ddab3513339cf05ad6', 'Arbitrator (Solomorne)', {
        feats: [
            'e9fc0a90ebe8458a86c9b7db9f6770b3', // Swift Justice
            'a2437c418d824e1b990eac368c6a9273', // Fulminating Shot
        ],
    }),
    option('cd1baf99dad544168bbf4962b3389d94', 'Arbitrator', { subSelectionId: '090a3dc366dd4a6c9dcc7bf4239cd768' }),
]);

const SanctionedPsyker = selection('Sanctioned Psyker', '912495ad4ffc4c4da72819d2602f7976', [
    option('89473c8809654dcfa003d1c1e6399c70', 'Biomancer', {
        feats: [
            '5fa599e5cffc4bab93d6b07f68e0e6ba', // Biomancy
            '3156e8c03317444fb5a3097d408273d1', // Biomancy > Iron Arm
        ],
    }),
    option('c06c977585be4dea87cce167188ab68c', 'Divinator', {
        feats: [
            '196d258a786c42e68eb4a468efb0089e', // Divination
            'e98b254ea4db498c81f8e925adf959b5', // Divination > Forewarning
        ],
    }),
    option('18647a9ed2ea4d98b950cfb8cae7c91a', 'Pyromancer', {
        feats: [
            'b4d60f6a91b94d02840a58fd9df863cd', // Pyromancy
            'f5720a225be24bed8d1ed62006cd18aa', // Pyromancy > Ignite
        ],
    }),
    option('8ecd0d7d642e4e73a40e02ad781bfafa', 'Sanctic', {
        feats: [
            'a6a38016b90148878593d977d96b8264', // Sanctic Powers
            '3a7f9607c84d4f2caa97e59b2b5e2afe', // Sanctic > Word of the Emperor
        ],
    }),
    option('3bc17e7685f343a39b6a800f7f95a623', 'Telepath', {
        feats: [
            'c074bd8a210743f48cbb536e3c7c677f', // Telepathy
            'b78dfb1ac4984a8298369004019e95d7', // Telepathy > Psychic Scream
        ],
    }),
    option('3180fee0775146bc905322a318e93600', 'Telepath (Legacy)', {
        feats: [
            'c074bd8a210743f48cbb536e3c7c677f', // Telepathy
            'b78dfb1ac4984a8298369004019e95d7', // Psychic Scream
        ],
    }),
]);

const Arbitrator = selection('Arbitrator', '090a3dc366dd4a6c9dcc7bf4239cd768', [
    option('2d6fa8bc6c064d2580388e97db49ae82', 'Vigilant', {
        feats: [
            'e9fc0a90ebe8458a86c9b7db9f6770b3', // Swift Justice
            'a2437c418d824e1b990eac368c6a9273', // Fulminating Shot
        ],
    }),
    option('037ac91349d945b785120849e8d51bf9', 'Castigator', {
        effect: 'deathSentence',
        feats: [
            '2533d30143ec4008ae7c1b0c0919a3ad', // Castigated!
        ],
    }),
    option('3ef2ffb9a92b4e4b9cde5371644e95d1', 'Subductor', {
        feats: [
            '613246cc28464ade9845da9b30dc65c3', // Ruthless Supression
            '747e37ddcc294865b5a9f5c83050db9a', // Assault Onslaught
        ],
    }),
]);

const DarkestHour = selection('Darkest Hour', 'a54affd2f8404dbcbffc3e0312061b17', [
    option('be767d8335c24f1788f543cef7fde0e6', 'None (Companion)'),
    option('4680708374fd4aba88651a420379c54c', 'Dark Signs Arbitrator'),
    option('04f4eca5cad54087a648a05168cbea96', 'Dark Signs Commissar'),
    option('6c68b0b4d1a64b2791473d4daaa50aec', 'Dark Signs Criminal'),
    option('7b7ece038d3343bfbf31646fecca3ea3', 'Dark Signs Ecclesiarchy'),
    option('47c83106aabf4e7f98597c6e12cc80c6', 'Dark Signs Militarum'),
    option('4385c080dade487fa7b743b5e2600662', 'Dark Signs Navy'),
    option('12c37b4a75944ce79edaa02fac6dd751', 'Dark Signs Nobility'),
    option('5b6e0dff115643559d0eba1f1328ace7', 'Dark Signs Psyker'),
    option('8523fd0f7081464d996648118aaf98fe', 'Shame Arbitrator'),
    option('8a83889572ac45bd80a9941a9cd0e9b8', 'Shame Commissar'),
    option('368650db0ef647fd8e62b680386dc071', 'Shame Criminal'),
    option('a88fa4c3b3de42408a1030e864a28c18', 'Shame Ecclesiarchy'),
    option('bdb92a5b23374aa5be57e0e37f76e65f', 'Shame Militarum'),
    option('fd5566807b6f4a79ad0972fb97d3cb9b', 'Shame Navy'),
    option('139f390bf5c84cee95846301020baeaf', 'Shame Nobility'),
    option('a3c6bfc6917a49718a333f1e3ed4b2aa', 'Shame Psyker'),
    option('49ca462e0c6e48c9b9fe31698176cb45', 'Tortures Arbitrator'),
    option('a609de0f250d499fbaffcfd37c59c5fd', 'Tortures Commissar'),
    option('9380ef2326334b2d95e1eeacbb785cef', 'Tortures Criminal'),
    option('7f05891ab82b48b2b9aef99722024591', 'Tortures Ecclesiarchy'),
    option('78797666bb9f4a4a81dea0a6e9c21d65', 'Tortures Militarum'),
    option('4a142f95698445c9a4ad22b921612d6d', 'Tortures Navy'),
    option('2e0e2530061f4d97abd7ba11f9e171e6', 'Tortures Nobility'),
    option('cc456183aedf4616aaa44040cb08bcb7', 'Tortures Psyker'),
]);

const MomentOfTriumph = selection('Moment Of Triumph', 'd97cf3c474034359851b1a8ffba73715', [
    option('1420e40e2a114a8b961a5587381359e0', 'None (Companion)'),
    option('872a161ed63e441a9196d22fb7651112', 'Feat Of Mind Arbitrator'),
    option('7dbb4d8408c34bf0a840b277feafa021', 'Feat Of Mind Commisar'),
    option('12af6c0764aa4cd0a51719cb16dd56be', 'Feat Of Mind Criminal'),
    option('53befc9fdc6f4856ae8aaa14d67356ca', 'Feat Of Mind Ecclesiarchy'),
    option('eed7083c3cda430bb03a38063576fcf2', 'Feat Of Mind Militarum'),
    option('18de8919406c4d589a0b74a512f04608', 'Feat Of Mind Navy'),
    option('83b0ed54c3ed48129b91860e873c4952', 'Feat Of Mind Nobility'),
    option('fd2e95e7e1254088a4959bde4f219105', 'Feat Of Mind Psyker'),
    option('f31d8202501640eea9e6a934c436d2b2', 'Glory Arbitrator'),
    option('d92ccc0f17a14e8e8df0082edbd0427a', 'Glory Commissar'),
    option('ad3286f82b9044968f64264c9f431068', 'Glory Criminal'),
    option('5d6f71aa393340908f26b27474021fd6', 'Glory Ecclesiarchy'),
    option('dd15357977564606a598b5454f4fb37c', 'Glory Militarum'),
    option('c73eca5c4570412097a2399a98403baf', 'Glory Navy'),
    option('57956895f8a1469e8cb5c27a6a5fcd52', 'Glory Nobility'),
    option('66a1900bac4f4c2db6bfd1254b10126d', 'Glory Psyker'),
    option('535c75aeaa174618a5c05f0478952c72', 'Great Deed Arbitrator'),
    option('36928a81856640ea9296904a7b9f2178', 'Great Deed Commissar'),
    option('9aa6694a186d4af6b64d0ead2a4c312c', 'Great Deed Criminal'),
    option('675cb7de11ec49559ca1a5ef314b8676', 'Great Deed Ecclesiarchy'),
    option('4307806003254495a4ab2d72cdc17afe', 'Great Deed Militarum'),
    option('cea0b1fe9e854f129e1aa37d2c8526f1', 'Great Deed Navy'),
    option('f244d8cd9fd74a8594e6ee6d81e6ed3f', 'Great Deed Nobility'),
    option('c160ccb31fc64d70bee6f9860aebc007', 'Great Deed Psyker'),
]);

const Attribute1 = selection('Attribute 1', '6d7a24a3a9bc4dc88b362bcce25f4dda', ALL_ATTRIBUTES);
const Attribute2 = selection('Attribute 2', 'c8651fb533d64fd8a9bfa0121f309250', ALL_ATTRIBUTES);
const Attribute3 = selection('Attribute 3', 'ea79d49a3c8944d4a59b333956feca4e', ALL_ATTRIBUTES);
const Attribute4 = selection('Attribute 4', 'f0119fa971ca445ea27ed327f6c0603c', ALL_ATTRIBUTES);
const Attribute5 = selection('Attribute 5', 'e957c9f30faa466b8c58d9482592c011', ALL_ATTRIBUTES);
const Attribute6 = selection('Attribute 6', '31bd1811b7024abba2bb29b8bc079ce0', ALL_ATTRIBUTES);

/** The character creation selections by role. */
export const SELECTIONS = Object.freeze({
    homeworld: Homeworld,
    forgeWorld: ForgeWorld,
    imperialWorld: ImperialWorld,
    occupation: Occupation,
    sanctionedPsyker: SanctionedPsyker,
    arbitrator: Arbitrator,
    darkestHour: DarkestHour,
    momentOfTriumph: MomentOfTriumph,
    attribute1: Attribute1,
    attribute2: Attribute2,
    attribute3: Attribute3,
    attribute4: Attribute4,
    attribute5: Attribute5,
    attribute6: Attribute6,
});

/** Every known character creation selection. @type {readonly CharacterSelection[]} */
export const ALL_SELECTIONS = Object.freeze(Object.values(SELECTIONS));

const SELECTION_LOOKUP = new Map(ALL_SELECTIONS.map(entry => [entry.selectionId, entry]));

/** The definition of a character creation selection by its blueprint id. @returns {CharacterSelection | undefined} */
export function findSelection(selectionId) {
    return SELECTION_LOOKUP.get(selectionId);
}

// ---------------------------------------------------------------------------
// Smaller tables
// ---------------------------------------------------------------------------

/** `Path` written for a repaired creation selection, by unit type (the origin path of the unit). */
export const ORIGIN_PATHS = Object.freeze({
    Player: '45181a40472441a8904a5282f83693f4',
    Mercenary: '45181a40472441a8904a5282f83693f4',
    Companion: '68eaf96bad9748739ca44fedc7b5c7c4',
});

/**
 * Facts a feature grants through its AddFacts components, for the features
 * where that matters when the granting feature is removed. The desktop editor
 * reads the complete list from the game's blueprint files when they are
 * available and falls back to this table otherwise.
 */
export const FALLBACK_FACT_GRANTS = deepFreeze({
    // Ministorum Priest -> War Hymn, Ecclesiarchy starting feature
    d840a5dc947546e0b4ac939287191fd8: ['33638b28fa5e49748f4a7a5eed5ec035', '171462027afe4bc6be83799f44fa9995'],
    // War Hymn feature -> War Hymn ability
    '33638b28fa5e49748f4a7a5eed5ec035': ['c647c1c4a1a14c9cb31217ee439164ff'],
});

/** `UnitFact` blueprints that mark a unit as the master of a pet. */
export const PET_OWNER_FACTS = Object.freeze([
    '91469656b6fb406f9d9abd036b502b05', // Master_ArbitesCyberMastifGlaito_PetOwner
    '3f59ef1fcd024364b0e2bbdd3b29d4fe', // Master_ArbitesCyberMastiff_PetOwner
    '8112234fb07a40db998b3621f3bb5c9f', // Master_CyberEagle_PetOwner
    'ef6aa17f2c044943831909bb619a59dd', // Master_ExperimentalServitor_PetOwner
    'cd7617e9f2034aeaad3426a9a6b12a81', // Master_PsykerPsyberRaven_PetOwner
    'caf58f47004f4268a2eacc55e089f3e9', // Master_ServoskullSwarm_PetOwner
]);

/** `$type` values of the parts a pet's master carries. */
export const PET_OWNER_PARTS = Object.freeze([
    'Kingmaker.UnitLogic.Parts.UnitPartPetOwner, Code',
    'Kingmaker.UnitLogic.Parts.UnitPartNotMoveTrigger, Code',
    'Kingmaker.UnitLogic.Parts.UnitPartFollowedByUnits, Code',
]);

/** Unit blueprint of the companion Solomorne, whose story needs him to stay above level 15. */
export const SOLOMORNE_UNIT = 'a699795d21f74159abb00f9a217fa97d';
