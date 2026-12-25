/**
 * The 50 cars on the sign-in page's car wall: the same for every visitor, in this order,
 * shipped with the app so the page reads nothing to draw them. Picked once from verified,
 * photographed catalogue entries (one per make where possible). To change the wall, edit
 * this list.
 */
const M = "https://minigt.tsm-models.com/upload/";

export const LOGIN_WALL_CARS: { name: string; image_url: string }[] = [
  ["Abarth 595", "picfile_list/e2d939e08cf85bd5afc7f54327d72f4520250823033008459.jpg"],
  ["'25 Acura ARX-06 GTP", "picfile_list/9902b46b5d5645343df7ad8bbaae33c320260929182559985.jpg"],
  [
    "Alfa Romeo C43 #24 Zhou Guanyu",
    "picfile_list/5cdfde58d969f5d0f9ed4002a0d4850120240930072210949.jpg",
  ],
  [
    "AlphaTauri AT03 #22 Yuki Tsunoda",
    "picfile_list/7b05cfb96bbee12e05fe3a7311665f6b20231104235116595.JPG",
  ],
  ["AMC Hornet X Hatchback", "picfile_list/e5c5d6bd5951d08031c3ab11ad72759d20261117171827210.JPG"],
  [
    "'24 Aston Martin AMR24 #18",
    "picfile_list/d86db8d25da7cb9dd4161b25c013c22220260929060357148.jpg",
  ],
  ["ABT Audi RS6 Signature Edition", "mini_gt/products_gif/product_pic_big/1676054514_580293.JPG"],
  ["Bentley Flying Spur", "mini_gt/products_gif/product_pic_big/1643071535_372328.JPG"],
  ["BMW 750Li xDrive", "mini_gt/products_gif/product_pic_big/1658103536_484435.JPG"],
  ["Bugatti Centodieci", "mini_gt/products_gif/product_pic_big/1649450105_375362.JPG"],
  ["Cadillac V-Series.R #02", "picfile_list/b6d030c1efb3e1eada77743bdef1739120240908160501780.JPG"],
  ["Chevrolet Corvette Z06", "picfile_list/f847fc4b32a8f3064c64560cea912aba20240908151618357.JPG"],
  ["Citroen 2CV", "picfile_list/208dd42a543fe338ce45e83fd299313720260629174848419.JPG"],
  ["Datsun Pro Street SK510", "mini_gt/products_gif/product_pic_big/1628703593_324959.jpg"],
  ["Ducati Panigale V4S", "picfile_list/1591b72294db90413febd48108dfb0c220261013174017743.JPG"],
  ["Eunos Roadster", "mini_gt/products_gif/product_pic_big/1643314887_331284.JPG"],
  ["Ford XB Falcon GT #33", "picfile_list/5d47e167b6bc4b4f3d298957958285a320260917201140310.JPG"],
  ["Honda NSX-GT", "picfile_list/3989790409d03c34dfe30a55fce4758020240927210305304.JPG"],
  ["Hyundai Elantra N", "mini_gt/products_gif/product_pic_big/1664903952_437759.JPG"],
  [
    "Isuzu N-Series Vehicle Transporter",
    "mini_gt/products_gif/product_pic_big/1643072802_323616.JPG",
  ],
  ["Jaguar XKR", "picfile_list/a8e2f562511c99fcdc1702fc49d2d1ce20260420171314670.JPG"],
  ["Lamborghini Revuelto", "picfile_list/08d8747b594877b28a5956be99c7986720260901171937970.jpg"],
  [
    "'93 Lancia Delta HF Integrale Evoluzione",
    "picfile_list/05fbd9a01dc10c34f3b5ddc2d20fdfba20260818185934255.JPG",
  ],
  [
    "Land Rover Range Rover 1981",
    "picfile_list/990e5ac8dd6c733f1a783fed91c0992e20251102041113673.JPG",
  ],
  [
    "Lincoln Capri Hot Rod 1954",
    "picfile_list/b7c567278787a8e2461d1c909b0101d520240908002518745.JPG",
  ],
  [
    "Lotus 99T #12 Ayrton Senna",
    "picfile_list/03410c1d2a61105e9bd1bd4a93a9382720260929174852756.jpg",
  ],
  ["Mazda RX-7", "picfile_list/5bcf8cc5b27642accb4603f7b84fbe7020260901171328770.jpg"],
  ["McLaren Artura", "picfile_list/15604122a30bb9e105610fe7216ac6f120240928212351627.JPG"],
  [
    "Mercedes-AMG GT3 Triple Eight",
    "picfile_list/dd017ae04706cd1dd4a692db64efd1f420260704000243952.JPG",
  ],
  [
    "Mercedes-Benz S680 Maybach",
    "picfile_list/d4af9898824799f7cead54cd0280709320250511194820551.JPG",
  ],
  ["Mercedes-AMG EQS 53", "picfile_list/5cc514bf3dcb37b61154852ef305f34b20260818190239496.JPG"],
  [
    "Mercedes-Benz Actros car carrier",
    "mini_gt/products_gif/product_pic_big/1684216906_145483.JPG",
  ],
  ["Mercedes-Maybach S680", "picfile_list/34a5ae8e05fbf033178f3302bcebe65620231211222355867.JPG"],
  [
    "Nissan LB-ER34 Super Silhouette Skyline",
    "picfile_list/db7f97b0c9cc6894de4a7a3652f56fc620260901162908478.jpg",
  ],
  ["Red Bull Racing RB20", "picfile_list/93ae1d7678b2cdd673ec058545d4f21320260929191316148.jpg"],
  ["Pagani Huayra Roadster", "mini_gt/products_gif/product_pic_big/1566839515_90905.JPG"],
  ["Porsche 911 Carrera", "picfile_list/eaad0c60b8478cb54a5b6a24b5d84edf20260901164613859.jpg"],
  [
    "Range Rover 1982 Camel Trophy",
    "picfile_list/72df4ff421a3984307756990b57fecfb20230828020553095.JPG",
  ],
  [
    "RB VCARB 01 #3 Daniel Ricciardo",
    "picfile_list/2f7b91537a5126acda57e90a553a042d20251214231608593.JPG",
  ],
  [
    "Red Bull RB16B #11 Sergio Pérez",
    "picfile_list/9ddbca1c64351eb85b981cb81283990f20240907232306505.jpg",
  ],
  [
    "Red Bull RB18 #1 Max Verstappen",
    "picfile_list/6e651d940932c90c04964b720f18f4fa20231104235251037.JPG",
  ],
  ["Ruf Rodeo", "mini_gt/products_gif/product_pic_big/1670359849_470186.JPG"],
  ["Scania 770S B8X4NA", "picfile_list/958fc24261ad12e29d5c9ee24478dea320260929054915348.JPG"],
  ["Shelby GT500 SE Widebody", "mini_gt/products_gif/product_pic_big/1658176438_443598.JPG"],
  ["Subaru Impreza WRC97 #3", "mini_gt/products_gif/product_pic_big/1676054165_578848.JPG"],
  [
    "Toleman TG184 #19 Ayrton Senna",
    "picfile_list/68e68b8cfbdbaea2575de10f609985d020260929175605279.jpg",
  ],
  ["Toyota TRD 3000GT", "picfile_list/f183fc526303cc9436eda632218f563c20260901165917779.jpg"],
  [
    "Volkswagen ID. Buzz Prototype",
    "picfile_list/88a60bf3715bdcd1e8d1fa01c132ef4320241202223127276.JPG",
  ],
  [
    "Western Star 49X w/ Reefer",
    "picfile_list/b7a26daae1d0595f5c015ab85f5e278420240909080027774.jpg",
  ],
  [
    "Eva RT Test Type-01 X Works GT-R #33",
    "mini_gt/products_gif/product_pic_big/1588778790_176290.JPG",
  ],
].map(([name, path]) => ({ name, image_url: M + path }));
