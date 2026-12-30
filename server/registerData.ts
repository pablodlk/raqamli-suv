// The district's staff and the farmers each of them looks after. The server adds them by itself (see applyBuiltInRegister).
// The repository can be read by others: phone numbers, logins and passwords must not be written here.

import type { Register, RegisterStaff } from './register.ts';

/** Raise by one after adding a list below, and say in builtInRegister since which version it is there. */
export const BUILT_IN_REGISTER_VERSION = 2;

const STAFF: Record<string, string> = {
  xodim_01: 'Xakimov Obodbek',
  xodim_02: 'Oybek Davronov',
  xodim_03: 'Xazratov Komil',
  xodim_04: 'Otamurodov Ikrom',
  xodim_05: 'Jurayev Sanjar',
  xodim_06: 'Usmonov Ubaydullo',
  xodim_07: 'Xoliyorov Otayor',
  xodim_08: 'Maxsiddinov Samariddin',
  xodim_09: 'Xaydarov Azim',
  xodim_10: 'Ishpulatov Anvar',
  xodim_11: 'Sodikov Jamol',
  xodim_12: 'Tilovov Javlon',
  xodim_13: 'Eshov Toir',
  xodim_14: 'Xushnazarov Davron',
  xodim_15: 'Normatov Sherxon',
  xodim_16: 'Dinara Dexqonobod',
  xodim_17: 'Turakulov Raxim',
  xodim_18: 'Kunuzaqov Ravshan',
  xodim_19: 'Qo‘lmurodov Faxriddin',
  xodim_20: 'Xo‘jayev Farxod',
  xodim_21: 'Abdurashidov Obidjon',
  xodim_22: 'Qayumov Asliddin',
  xodim_23: 'Rajabov Maxkambek',
  xodim_24: 'Djumayev Xabibjon',
  xodim_25: 'Kuziyev Aziz',
  xodim_26: 'Kuziyev Dexkonboy',
  xodim_27: 'Namozov Buri',
  xodim_28: 'Xalilov Asror',
  xodim_29: 'Baxramov Nabijon',
};

/** Who looks after the farmers (one or two IDs of staff), then the number and name of each farmer. Numbers must never be reused. */
const FARMERS: [staff: string[], farmers: [no: number, name: string][]][] = [
  [
    ['xodim_12'],
    [
      [1, 'Bektup ziyo agro'],
      [2, 'Firdavs Sabrina Parvina'],
      [3, 'Saxovat'],
      [4, 'Sokin'],
      [5, 'Qaxramon 2020'],
      [6, 'Sher-Bek Shox A'],
    ],
  ],
  [
    ['xodim_11'],
    [
      [7, 'Abdullayev Dusmurod Sultonovich'],
      [8, 'Ibroxim 2121'],
      [9, 'Nodirjon Navruzjon Ortiqov'],
      [10, 'Shovxi bobo'],
      [11, 'Nurbek Akrom paxtazori'],
      [12, 'E-Baxor'],
      [13, 'Shavkatning oltin yerlari'],
      [14, 'Hisobchi -2020'],
      [15, 'Qalqon 2020'],
      [16, 'Juliyev Xabib'],
      [17, 'Sultonov Ibodulla'],
      [18, 'Togaynazar Abdumalik chorvasi'],
      [19, 'Zamindor tumor'],
    ],
  ],
  [
    ['xodim_29'],
    [
      [20, 'Ochilova Norbuvi Shomurodovna'],
      [21, 'Bexruzbek Diyorbek yerlari'],
      [22, 'Usta Urin Kuldoshi'],
      [23, 'Ne’mat Alimov dalalari'],
      [24, 'Yangi Korlik dalasi'],
      [25, 'Xosilot Farxod barakali mexnat'],
      [26, 'Murodxon Eshon bobo'],
      [27, 'Shabbonaxon porloq dalalari'],
      [28, 'Xushnudi jaxon yerlari'],
      [29, 'Xasan bobo unumdor yerlari'],
      [30, 'Maxan xosilot boglari'],
      [31, 'Uygun LTD'],
      [32, 'Nilufar xosildor yerlari'],
      [33, 'Xakimov Baxodir parandasi'],
      [34, 'Sarvarbek oltin boshogi'],
    ],
  ],
  [
    ['xodim_06'],
    [
      [35, 'Binokulov Jonibek Abdumuminovich'],
      [36, 'Osiyo Paxtachi Abdunazar'],
      [37, 'Sindorbek Sardorbek dalasi'],
      [38, 'Olti ug‘li dalasi'],
      [39, 'Umida Sharipova'],
      [40, 'Zarafshon dala 2020'],
      [41, 'Odilov Amirtosh Ergashevich'],
      [42, 'Norbuvi'],
      [43, 'Aybibi A’loxon Ra’noxon'],
      [44, 'Murodulla Ergashev'],
      [45, 'Xushnazarov Aslidin SAJ'],
      [46, 'Abdusamad Said bobo izdoshlari'],
      [47, 'Choshtepa chorva invest'],
      [48, 'Choshtepa Shukur chorva'],
      [49, 'Fayz g‘allakor'],
    ],
  ],
  [
    ['xodim_08'],
    [
      [50, 'Parvina, Firdavs, Sabina dalasi'],
      [51, 'Anorov Odil Muxiddinovich'],
      [52, 'Shamsidin Nomirov orzusi'],
      [53, 'Sayfiddin bobo yangi yerlari'],
      [54, 'Golden pond Q.Sh.S'],
    ],
  ],
  [
    ['xodim_07'],
    [
      [55, 'Rizki farovon zamin'],
      [56, 'Eshdavlatov yerlari'],
      [57, 'Odinayev Bekzod Sheraliyevich'],
      [58, 'Namunaning zarli dalasi'],
      [59, 'Usta Xushbok orzusi'],
      [60, 'Baxtiyor Xushanov dalasi'],
      [61, 'Xumor bin baraka'],
    ],
  ],
  [
    ['xodim_10'],
    [
      [62, 'Nodir dala'],
      [63, 'Bobomdan qolgan dalalar 2020'],
    ],
  ],
  [
    ['xodim_08'],
    [
      [64, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
  [
    ['xodim_10'],
    [
      [65, 'Yashnarbek Ishdavlatov Kudrat'],
      [66, 'Sa’dinov Safar bogi'],
      [67, 'Sadrdin orzusi'],
      [68, 'Ziyovuddin Biroker 2022 MCHJ'],
      [69, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
  [
    ['xodim_09'],
    [
      [70, 'Sofiya Xushbok dalasi'],
      [71, 'Abdumumin bobo xirmoni'],
    ],
  ],
  [
    ['xodim_05'],
    [
      [72, 'Jonibek Bekzod dalasi 2020'],
      [73, 'Avaz bobo zamini 2021'],
      [74, 'Shifobaxsh yerlari'],
      [75, 'Norkobil Zafar chorvasi fx'],
      [76, 'Paxtachi sotton sluster MCHJ'],
      [77, 'Dovudbek G‘aybulla ugli'],
      [78, 'Bepoyon yerlar saxovati'],
      [79, 'Nihol zamini 2021'],
      [80, 'Dilmurod Chorva xujaligi'],
      [81, 'Malika Chutboy kizi'],
      [82, 'Otabek Asilbek Asila savdo mchj'],
      [83, 'Omadli galla dalasi'],
      [84, 'Xasan bobo-2'],
      [85, 'Guzal Urinova dalasi'],
      [86, 'Miyor bobo yerlari'],
      [87, 'Axmad tinik Xamid nur'],
      [88, 'Dusmatov Norberdi Sattorovich'],
      [89, 'Xolmumin Farxod dalasi'],
    ],
  ],
  [
    ['xodim_24'],
    [
      [90, 'Boboyev nurli yerlari'],
      [91, 'Billur maysazor 2020'],
      [92, 'Nurli tong MCHJ'],
      [93, 'Zubayda Kaxramon'],
      [94, 'Mavlon Baxodir paxtasi'],
      [95, 'Yuksak yengilmas'],
      [96, 'Izzatulla asl yerlari'],
      [97, 'Malika kudugi'],
      [98, 'Safarobod obod yerlari'],
      [99, 'Ortiq ota Parda ona xirmoni'],
      [100, 'Xudoyberdi Gaybulla Chinni bogi'],
      [101, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
  [
    ['xodim_27'],
    [
      [102, 'Muzaffar'],
      [103, 'Beshkuduk oltin tolasi'],
      [104, 'Temir bobo'],
      [105, 'Ziyoviddin dasht tolasi'],
      [106, 'O‘rik Guli NOA'],
      [107, 'Ziyovuddin paxta galla'],
      [108, 'Serxosil paxta dalasi'],
      [109, 'Uzun kir dalasi'],
      [110, 'Paxtachi sotton sluster MCHJ'],
      [111, 'Shamsi nur chorva'],
      [112, 'Urta oltin olmasi'],
      [113, 'Eshkobil gulzor bogi'],
      [114, 'Kukterakzor'],
      [115, 'Ziyovuddin farovon paxtazori'],
      [116, 'Tustovuqlar makoni'],
      [117, 'Nazar Raximov yerlari'],
      [118, 'Guzal Elbek zamini'],
    ],
  ],
  [
    ['xodim_25'],
    [
      [119, 'Mehnat rohat baraka fayz'],
      [120, 'Gulnora Asliddin Feruza'],
      [121, 'Boytup Maxsiddin RAS'],
      [122, 'Xondamir orzulari1'],
      [123, 'Xosildor Sherbek g‘allachilik dalasi'],
    ],
  ],
  [
    ['xodim_26'],
    [
      [124, 'Adxamjon nurli yerlari'],
      [125, 'Asilbek ilgor paxtakor'],
      [126, 'Umidli Setora dalalari'],
      [127, 'Turniyoz bobo yerlari'],
      [128, 'Mubina oltin dalasi 777'],
      [129, 'Chinor yaqinidagi unumdor tuproq'],
    ],
  ],
  [
    ['xodim_23'],
    [
      [130, 'Toshniyazov Umrzoq dalasi'],
      [131, 'Toshkuvir chorbogi'],
      [132, 'Xamidjonning porloq yerlari'],
      [133, 'Baxri dili dalasi'],
      [134, 'Prim bobo'],
      [135, 'Oblaqul Toshev dalasi'],
      [136, 'Abdulla bobo barakali dalasi'],
      [137, 'Norbo‘ta Meyliyevich dalasi'],
    ],
  ],
  [
    ['xodim_22'],
    [
      [138, 'Oynusxa Abdulla Usmon Xamro'],
      [139, 'Bodoyning saxovatli yeri'],
      [140, 'Ruzikulov Utkir Nematillayevich'],
      [141, 'Davlatbekning serhosil yerlari'],
      [142, 'Raim Vafo dalasi'],
      [143, 'Dilband Xusan bogi Shams'],
      [144, 'Eshkuvvatov Gulam yerlari'],
    ],
  ],
  [
    ['xodim_18'],
    [
      [145, 'Mirzayev Shuxrat Kenjayevich'],
      [146, 'Xondamir xirmonlari'],
      [147, 'Zulmanov Bobur yerlari'],
      [148, 'Sarapan dalalari'],
      [149, 'Maxorat ishtiyok ezgulik'],
      [150, 'Paxtachi zamin paxtazor'],
      [151, 'Odilxon Ziyo zamini'],
      [152, 'MOTRID BESTSEEDS'],
      [153, 'Sarbazor naslchilik chorvasi'],
      [154, 'Jasurbek Xirmoni'],
    ],
  ],
  [
    ['xodim_21'],
    [
      [155, 'Yangi hayot dalalari 7777'],
      [156, 'Sardor ilg‘or paxtakor'],
      [157, 'Avangard'],
      [158, 'O‘z agro saxovat yerlari'],
      [159, 'Sayqal zamin 1'],
      [160, 'Sayqal xirmon'],
      [161, 'Raximov Xamza dalasi'],
      [162, 'Asqar Baxtiyorov chorvasi'],
    ],
  ],
  [
    ['xodim_17'],
    [
      [163, 'Suluvkurgon paxta dalasi'],
      [164, 'Chavandoz paxta dalalari'],
      [165, 'Farrux'],
      [166, 'Baxtibek to‘qay dalalari'],
      [167, 'Barakali xirmon dalasi'],
      [168, 'Zulmonov Baxtiyor yerlari'],
      [169, 'Bo‘ztuproq saxovati'],
    ],
  ],
  [
    ['xodim_19'],
    [
      [170, 'Jayxun paxta dalasi'],
    ],
  ],
  [
    ['xodim_15'],
    [
      [171, 'Xo‘ja asl yerlari'],
      [172, 'Jasurbek asl yerlari 777'],
      [173, 'Marvarid gul dalasi'],
      [174, 'Lukmon bobo nurli yerlari'],
      [175, 'Moxiyat AMM'],
      [176, 'Bonu asal bog zamini'],
      [177, 'Qora tulpor zamini'],
      [178, 'Kamolov Mirkomil'],
      [179, 'Yaxshiboy Eshkuvvatov'],
      [180, 'Eshmirza bobo barakali zamini'],
      [181, 'Xolmurod bobo barakali zamini'],
      [182, 'Sharofiddin yodgorlik dalasi'],
      [183, 'Jura Iso zamini'],
      [184, 'U.A.Karomat'],
      [185, 'Abdulaziz unumnor tuproq dalasi'],
      [186, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
  [
    ['xodim_14'],
    [
      [187, 'Oktepa Istikbol avlodlari'],
      [188, 'Oktepa oltin vodiy'],
      [189, 'Oktepa agro gold MCHJ'],
      [190, 'Oqtepa yaylov yerlari MCHJ'],
      [191, 'Ulmas'],
      [192, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
  [
    ['xodim_13'],
    [
      [193, 'Utkir chorva invest'],
      [194, 'Shirin shakar mevalar bogi'],
      [195, 'Aziz bobo dalalari'],
      [196, 'Kiygos gullagan bog'],
      [197, 'Dilnoza oltin yerlari'],
      [198, 'Abdurasul bobo oltin dalasi'],
      [199, 'Ustoz Zafar paxtakorlari'],
      [200, 'Adolat'],
    ],
  ],
  [
    ['xodim_13', 'xodim_15'],
    [
      [201, 'Xotamov Sanjar'],
      [202, 'Baxriddin Ruziyev xosildor yerlari'],
      [203, 'Kodirov Oltinboy dalalari'],
      [204, 'Xamrokul Normurodov'],
      [205, 'Nur Ozodbek Shaxrizoda bog‘bonlari bogi'],
      [206, 'Dehqonobod agro invest 1974 MCHJ'],
    ],
  ],
  [
    ['xodim_04'],
    [
      [207, 'Toshmurod bobo EGZ'],
      [208, 'Urok bobo fayzli dalalari'],
      [209, 'Sodik bobo nurli dalalari'],
      [210, 'Nazarov Okbuta F.X.A.'],
      [211, 'Shomurod ota unumli yerlari'],
      [212, 'Ulugbek Diyorbek oltin dalasi'],
      [213, 'Tog‘ bag‘ridagi olmazor'],
      [214, 'Otabek Sarvarbek maydonlari'],
      [215, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
  [
    ['xodim_03'],
    [
      [216, 'Iroda paxtakori'],
      [217, 'Javohir Jasurbek Ozodbek'],
      [218, 'Chorvachi'],
      [219, 'Mustaqil'],
      [220, 'Omad ok oltin dalasi'],
      [221, 'Muzaffar Yoqud QKI'],
      [222, 'Baraka Dehqon Yerlari Mchj'],
    ],
  ],
  [
    ['xodim_03', 'xodim_04'],
    [
      [223, 'Xayrabod'],
      [224, 'G‘aybulla ota yerlari'],
      [225, 'Asadbek baraka fayz dalasi'],
      [226, 'Ikrom hoji bobo yerlari mchj'],
      [227, 'Mamarasul bobo paxta yerlari'],
    ],
  ],
  [
    ['xodim_01'],
    [
      [228, 'Parmonov Saypillo Berdiboyevich'],
      [229, 'Paxtachi sotton sluster MCHJ'],
    ],
  ],
];

/** Heads of canals. Their passwords are made by the server, like everybody's. */
const CHIEFS: RegisterStaff[] = ([[1, 30], [31, 60], [61, 90]] as [number, number][]).map((canals, i) => ({
  id: `kanal_boshligi_${i + 1}`,
  name: `Kanal boshlig‘i ${i + 1}`,
  phone: '',
  tabletId: `Kanal-${i + 1}`,
  login: `kanal${i + 1}`,
  password: '',
  canals,
}));

export const chiefByUid = new Map(CHIEFS.map((c) => [c.id, c]));

/** What a server that already has the given version still lacks; so whoever was deleted there does not come back. */
export const builtInRegister = (since: number): Register => ({
  staff: [
    ...(since < 2 ? CHIEFS : []),
    ...(since < 1
      ? Object.entries(STAFF).map(([id, name]) => ({ id, name, phone: '', tabletId: '', login: '', password: '', canals: null }))
      : []),
  ],
  farmers:
    since < 1
      ? FARMERS.flatMap(([staff, farmers]) =>
          farmers.map(([no, name]) => ({ id: `fermer_${String(no).padStart(3, '0')}`, no, name, staff }))
        )
      : [],
});
