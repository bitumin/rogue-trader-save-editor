// Portrait images: maps the portrait blueprint GUID stored in a save to an image.
//
// The images live in `data/portraits/<folder>/<guid>.<ext>` and were imported from the
// original editor with `tools/build-portraits.mjs`, which also regenerates the id lists
// below. URLs are relative to the site root so the site works from any base path.
//
// Folders: main (characters), ships, pets, others, and duplicates. A "duplicate" is an
// alternative blueprint id for a picture that already exists in another folder; it is
// only used to look up the image of a portrait found in a save and is never offered
// for selection.

const BASE_URL = 'data/portraits';

// <generated:manifest>
const EXTENSION = 'webp';

/** Portrait ids (blueprint GUIDs) per image folder. */
const PORTRAIT_IDS = {
    main: [
        '0114a2db302c45a9bc780593d0ec5134',
        '05aca1a00dd4450da436696868650518',
        '06f05f1ecbd94cdcb2e74b1e81c34404',
        '1250c25cdf024de4bb8d638695edc7d3',
        '12a70d4ed7204766b38e730fb84cd998',
        '161e1dbda0854ee2b5b28bf2764be969',
        '1704807cd8944603b71331183ff36a1f',
        '1b9082909e854f6d97c366358a280102',
        '222fb5f4775344c495cf14af52a66eec',
        '266dedae5ac84028bd244148487d9766',
        '26fcb4dd7eb74d78b1f31dd7dc5a40c7',
        '28e3d61fbcb94305bdbfe3e598ef72c0',
        '295917ceecac418bbac0a508b12d8d2d',
        '2c0b05911f5046da9d969310ca2c2055',
        '2c211265f2024336a768518dedc5a152',
        '31b963f3e3054014ad03b1b30d60aa44',
        '35f87f6946654d15a6d5a0f4f86a304a',
        '3c1cff3901824c0298ba4abe1801c807',
        '3df3df7a73a544d79455a40e2dc1156a',
        '4529a9c97aba4385bf8eaf205144c72d',
        '4b62300c7ed24d5aa2d5cdb0d8fad056',
        '4c5f2c757f4042de94440725801c1f9c',
        '504e94a92d2440fa9a0f2b5c9bcdd1b7',
        '53f44b5aa25442ed8bedd0015e33d25c',
        '55da84d9292c43ea8963d64f216303cb',
        '59211816fc6a4556ab02d561ea388c02',
        '5994f323e0c840bd8283ca9ae290b2c2',
        '5ad8c1fce02e49c59ba05510f4e13246',
        '64cfcee7dd1340929f9dab5724b42147',
        '66a97cfbd4ae4eebac2aa8a461e5b714',
        '677e7ae07db14236b50f999c5c7cdd64',
        '68e23c766b9b42f0bcf09b642b8f5788',
        '74cf21d0be6044798e5b09c03eb3ca5e',
        '76169c62a9a848f8b4ac67a1cc19d6f1',
        '77183418df4044c18417108fec6ba627',
        '789d150f4e2b4f7da536980fcabdae31',
        '789d2b79edd445fc9e5a1b82b0d6e052',
        '7f06e09da991435fbe188cd9c38f39f3',
        '80679cc6d99745f09c33cf6c3b8936b8',
        '83f3fec9796c4f1f9adc326a9607131a',
        '84450d2b3b0642269c1ddd31fa25461c',
        '86163d32b05d4b14a7fb674c92c7113d',
        '86dbae3d61ce471b85db601216627f4c',
        '8a8849a784fc48168962c065e88552e8',
        '8d19acfeea77464783d579110e4a89e4',
        '8d986ebe39094b6f88bd448df504bc11',
        '8f00a7482297468fbf1ffd01b14c4d8b',
        '914c9411f0024f02aa4d3f5dd621841e',
        '9161045520d14731ab7cbcc74731545e',
        '942c9ad5ac1146dea04f03d2d35c6bdf',
        '9a7f3a541c0948d3b917489fdb162fd2',
        '9b3a3bb4f5084462ba7f36bf1872cd8f',
        'a0c6745df40a492391e848d090f4a861',
        'a23953738df04e5b9f1d04a52aab3582',
        'a61e103c6b324bb7b23d4e964d1e8392',
        'ac7139caf2544bc29e19a8f031635e63',
        'b1d071298e3449a48540c773d3610aac',
        'b57e63a38dd04b59ba3e9356d6b2448b',
        'b6775cf716d3403bac262be5e09c6ffd',
        'b8c150a212dc43b8ae2a580c0145fa20',
        'b8d2ec7c3efe42a3acd5957ead34d5ac',
        'b92f276612a14fc0901059bc04297ed2',
        'ba0ccb6a583f49b4a379b8d82f003e31',
        'ba1bdefff9f44351b0b7c139bf5b036f',
        'bb38824eb0c6415e88b526d31d58e7fb',
        'bc7bbeac07a34e82b9d9a6a48f129448',
        'bd0dee7996ee49de82411584295a20ed',
        'bde88426899249eca81c6a6cb5c2dcee',
        'c0021b321aec4686972310071c458105',
        'c366a9c0370a448b9e0cc2dd154bb1c9',
        'c5c1b233d2bd45a3a8809feeedd13f08',
        'cdbe4ee6c1d84803ac30c6b404984265',
        'd03e6b0de6994d8f8b10a8ad16ebd94e',
        'd41c1ad32fc1481093e92107e8ff5f50',
        'd78de329292a47e4a439ef463b826a52',
        'db208877d55c43bba8f1b59613a8e857',
        'db248f8c0357439bb49480e13a998e6a',
        'e1a2392330a3400ea742550380a6b292',
        'e4518e45e30e4514a6df9781601516eb',
        'e5fa9cc788be4459bc0b9c6a74968da6',
        'f0d5da655acb4b47846e52e8e97a5254',
        'f48daa3c66f54994a75d1bd79ee505e6',
        'f50b7dcf35984dc381d407f1f5534699',
        'fb37c94bea8c47888f806ac42b6d3097',
        'fed48810d8794e2db1f17b9bc46c4e0a',
        'ff12837a05b145cbaad143a2d2148192',
    ],
    ships: [
        '06ca7baebcec44e2841c1a69d2f28cf3',
        '079e1e67b06244b3899a2778801cbd93',
        '16bfa5ce90e243848cb80dc84fad2e94',
        '1e613d7722c940f19b2a269acf54d22f',
        '2ac7401f13444a2695e65eb6ef51c492',
        '311c41b68a164d298683a2d7cf5067b8',
        '38eb0383a2f84e1bb85492e56b73e76a',
        '3a5f52d73c7046299d035b23651a8753',
        '51881a2d7a6844cfb7dcb8a1ce22326f',
        '57684b3ce0af4a3da55c68bbc8f319eb',
        '57e23d90f09640b8a72be37d9e40d716',
        '59aa49404ed544be9a2a62c7d3919774',
        '5a514467b5f047b3b92e0d3cf5b9b65b',
        '70d3a6252a01409986c3d0ea9ddff634',
        '737ea32ab6774921a7893d8b7b262d2f',
        '74debf3d508243158f030f46a87d913f',
        '7b0d78e5cf354be89c6b0e693eb85c3b',
        '83f9b828d553463f8b453a67c6196a70',
        'a2533a7f103d4aa0b8590c1025bf0f6a',
        'a64bad1a93d04ba1b1e01eb834a9d44c',
        'acb6f7d8f76a43bf876ddfe8dcdd1092',
        'cdc97ecb70d44891a53444917acf9a71',
        'd34051be6ea4482f8a35a31eada64693',
        'de7aab9cd215490a8be1f05f57b07140',
        'e41964e278a747b5b0904d182d52bed5',
        'ebadc55b015a41c689a60b60b1c4d5c7',
    ],
    pets: [
        '28676476a9e14601b2e17de5fa65f65f',
        '5164ccb798dd434a81ad05cabba43263',
        '64c01932603e419585d9bfa92b8ba367',
        '9170af4bd2a7480bba619b444d1fb12c',
    ],
    others: [
        '0b34fcb81b794a24b65eea2fb86afd87',
        '1d073e2343224f7b95210528a91057f7',
        '2b16c70f251846ca887dd26273051f51',
        '371e3ca2760d4e409b3575763a7b5ed0',
        '3e59a7e018cf4c3aa2216d46a8398a70',
        '40176092129349e29f95ea31d237da66',
        '53c448448a3c4ef38454a523e0a1c825',
        '5c5d112aaf444ca8a451991da3f763c4',
        '64d4e332f2dd4229a54c766cbef6417f',
        '74a41831d7744873bdbb75dede8e7007',
        '7544e050f57b4639890276ace9f97370',
        '75b9f146f87c4071bae52c06a13eed06',
        'c12ee3c7bef84d959b5ce1203aa038ee',
        'd328a891cc7749f49e75b08b636f2ebd',
        'e412531302564174bdf77a540d11703b',
    ],
    duplicates: [
        '0bdd8b30d15c4ef98161e892ea23e904',
        '18186b724fec4422b0f9be118d3d70f3',
        '37eeed72b0954e939e562fc044764a5e',
        '393c78a0701f44d9bfb5b8f0b03942ab',
        '39d1fecbdf3e431d9ef1cb5e3c5d3c9b',
        '40bd5d4e729a455a8e5c4f30a7b85940',
        '4ecee5eb6a5a418cb27f038a797a69c5',
        '6970391528034023a1202bdafa6dbd04',
        '70b7902aff864c52895e5af608bd1323',
        '7533f397c1944fb8b82087ff9cf0634a',
        '87510d90cb3e4caca8488e09d2d0b9db',
        '9a131b6e82964501bc576b8c4aa48728',
        '9d2ca5db7b084db8956a587c294cff5e',
        '9d90025452cb47d98ff1f0f04682790d',
        'ae1b92a642c740dbb70d629b7c2649ae',
        'afc7b909441045398505df683d910885',
        'da1f48c6bf264a49b08a40efa122b2ee',
        'e0cf6da462a74ee1943d571b63f546c2',
        'fa0601e2b7fc4b0bb3fab783b4a4b62b',
    ],
};
// </generated:manifest>

/**
 * @typedef {object} Portrait
 * @property {string} id portrait blueprint GUID
 * @property {string} url image URL relative to the site root
 */

/**
 * @typedef {object} PortraitCategory
 * @property {string} id folder name: 'main' | 'ships' | 'pets' | 'others'
 * @property {string} label
 * @property {Portrait[]} portraits
 */

/** Selectable categories in display order. `duplicates` is lookup-only and not listed. */
export const PORTRAIT_CATEGORIES = Object.freeze([
    Object.freeze({ id: 'main', label: 'Main' }),
    Object.freeze({ id: 'ships', label: 'Ships' }),
    Object.freeze({ id: 'pets', label: 'Animals' }),
    Object.freeze({ id: 'others', label: 'Others' }),
]);

/** Shown for portraits without an image (custom portraits, unmapped blueprints). */
export const UNKNOWN_PORTRAIT_URL = `${BASE_URL}/unknown.jpg`;

/** @type {Map<string, string>} portrait id -> folder */
const FOLDER_BY_ID = new Map();
// Selectable folders win over `duplicates` should an id ever be in both.
for (const folder of ['duplicates', 'others', 'pets', 'ships', 'main']) {
    for (const id of PORTRAIT_IDS[folder]) FOLDER_BY_ID.set(id, folder);
}

const urlFor = (folder, id) => `${BASE_URL}/${folder}/${id}.${EXTENSION}`;

/**
 * Image URL for a portrait blueprint id, including lookup-only duplicates.
 * @param {string | null | undefined} id
 * @returns {string | undefined} URL relative to the site root, undefined when there is no image
 */
export function portraitUrl(id) {
    if (typeof id !== 'string') return undefined;
    const key = id.toLowerCase();
    const folder = FOLDER_BY_ID.get(key);
    return folder === undefined ? undefined : urlFor(folder, key);
}

/**
 * Whether the portrait id has an image (selectable or duplicate).
 * @param {string | null | undefined} id
 */
export function hasPortrait(id) {
    return portraitUrl(id) !== undefined;
}

/**
 * Category id ('main' | 'ships' | 'pets' | 'others' | 'duplicates') of a portrait.
 * @param {string | null | undefined} id
 * @returns {string | undefined}
 */
export function portraitCategoryOf(id) {
    return typeof id === 'string' ? FOLDER_BY_ID.get(id.toLowerCase()) : undefined;
}

/**
 * The selectable portraits grouped by category, in display order.
 * @returns {PortraitCategory[]}
 */
export function portraitCategories() {
    return PORTRAIT_CATEGORIES.map(({ id, label }) => ({
        id,
        label,
        portraits: PORTRAIT_IDS[id].map(portraitId => ({ id: portraitId, url: urlFor(id, portraitId) })),
    }));
}
