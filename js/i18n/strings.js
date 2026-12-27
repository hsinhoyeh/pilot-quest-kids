// strings.js — every UI and co-pilot string, zh-TW (with zhuyin at render time) and English.
// Pure data. Short lines with an icon; prompts are 8 words or fewer in English and 12 characters
// or fewer in zh-TW (test/i18n.test.js). Never use 一 or 不 in zh-TW: their spoken tone changes with
// the next character and no one has decided which reading the child sees.
// EN defines the key set (`StringKey = keyof typeof EN`); ZH_TW must have exactly the
// same keys, which `tsc` enforces through its type.

/** @satisfies {Record<string, string>} */
export const EN = /** @type {const} */ ({
  appTitle: 'Pilot Quest Kids',
  vehicle_airplane: '✈️ Airplane',
  vehicle_ship: '🚢 Ship',
  vehicle_rocket: '🚀 Rocket',
  comingSoon: '🔜 Coming soon',
  mode_mission: '🎯 Mission',
  mode_free: '🕊️ Free fly',
  lang_toggle: '🌐 中文',
  nav_back: '⬅️ Back',
  bump_tryAgain: '💥 Bump! Try again.',

  // mission
  mission_flyTo: '🎯 Fly to',
  mission_flyHome: '🏠 Fly home',
  mission_arrow: 'Direction to the target',
  flyby_title: '🎉 Fly-by!',

  // co-pilot: engine
  cp_praise: '⭐ Great job!',

  // co-pilot: takeoff
  cp_throttleUp: '⬆️ Push the throttle up.',
  cp_throttleUp_hint: 'Slide the throttle all the way up.',
  cp_reachGreen: '🟢 Wait for the green zone.',
  cp_reachGreen_hint: 'Watch the speed gauge turn green.',
  cp_pullUp: '🛫 Pull up gently!',
  cp_pullUp_hint: 'Hold the up button.',
  cp_waitForGreen: '✋ Not yet, wait for green.',
  cp_gearUp: '🛞 Gear up!',
  cp_gearUp_hint: 'Tap the gear button.',
  // co-pilot: cruise
  cp_turnToTarget: '↗️ Turn toward the arrow.',
  cp_turnToTarget_hint: 'Bank left or right to follow it.',
  cp_flyToTarget: '📍 Fly straight to the landmark.',
  cp_flyToTarget_hint: 'Keep the arrow pointing up.',
  cp_flyby: '👀 Fly low past the landmark!',
  cp_flyby_hint: 'Go a little lower.',
  cp_headHome: '🏠 Now fly home.',
  cp_headHome_hint: 'Follow the arrow to the runway.',
  // co-pilot: landing
  cp_slowDown: '⬇️ Pull the throttle down.',
  cp_slowDown_hint: 'Slow down to the green zone.',
  cp_gearDown: '🛞 Gear down!',
  cp_gearDown_hint: 'Tap the gear button again.',
  cp_flaps: '🪽 Flaps down!',
  cp_flaps_hint: 'Tap the flaps button.',
  cp_lineUp: '🛣️ Line up with the runway.',
  cp_lineUp_hint: 'Turn until the runway is ahead.',
  cp_descend: '🔽 Go down gently.',
  cp_descend_hint: 'Follow the glide path marker.',
  cp_touchdown: '🛬 Touch down softly.',
  cp_touchdown_hint: 'Keep the nose up a little.',
  cp_stop: '🛑 Throttle down and stop.',
  cp_stop_hint: 'Pull the throttle all the way down.',

  // landmarks
  lm_taipei101_name: 'Taipei 101',
  lm_taipei101_fact: 'Taipei 101 has 101 floors.',
  lm_eiffel_name: 'Eiffel Tower',
  lm_eiffel_fact: 'The Eiffel Tower is in Paris.',
  lm_pyramids_name: 'Pyramids',
  lm_pyramids_fact: 'The pyramids are very old.',
  lm_liberty_name: 'Statue of Liberty',
  lm_liberty_fact: 'She holds a torch up high.',
  lm_fuji_name: 'Mt. Fuji',
  lm_fuji_fact: "Mt. Fuji is Japan's tallest mountain.",
  lm_greatwall_name: 'Great Wall',
  lm_greatwall_fact: 'The Great Wall is very, very long.',
  lm_sydney_name: 'Sydney Opera House',
  lm_sydney_fact: 'Its roof looks like sails.',
  lm_bigben_name: 'Big Ben',
  lm_bigben_fact: 'Big Ben is a giant clock.',

  // sun icon
  sun_button: 'Change the time',

  // passport
  nav_passport: '🛂 Passport',
  passport_title: '🛂 My passport',
  passport_empty: '✈️ Fly to a landmark to get a stamp!',
  passport_slot_empty: 'Not visited yet',

  // no WebGL
  webgl_unavailable: "😢 This device can't show the 3D sky.",

  // cockpit controls (slice 7): short labels under each control's icon
  ctl_throttle: 'Throttle',
  ctl_up: 'Up',
  ctl_down: 'Down',
  ctl_left: 'Left',
  ctl_right: 'Right',
  ctl_flaps: 'Flaps',
  ctl_gear: 'Gear',
  ctl_rudder_left: 'Rudder left',
  ctl_rudder_right: 'Rudder right',
});

/** @type {Readonly<Record<keyof typeof EN, string>>} */
export const ZH_TW = {
  appTitle: '小小飛行員',
  vehicle_airplane: '✈️ 飛機',
  vehicle_ship: '🚢 船',
  vehicle_rocket: '🚀 火箭',
  comingSoon: '🔜 快來了',
  mode_mission: '🎯 任務',
  mode_free: '🕊️ 自由飛',
  lang_toggle: '🌐 English',
  nav_back: '⬅️ 回去',
  bump_tryAgain: '💥 碰！再試試看。',

  mission_flyTo: '🎯 飛去',
  mission_flyHome: '🏠 飛回家',
  mission_arrow: '目標的方向',
  flyby_title: '🎉 飛過了！',

  cp_praise: '⭐ 太棒了！',

  cp_throttleUp: '⬆️ 把油門往上推。',
  cp_throttleUp_hint: '油門推到最上面。',
  cp_reachGreen: '🟢 等速度到綠色。',
  cp_reachGreen_hint: '看速度表變綠色。',
  cp_pullUp: '🛫 輕輕往上拉！',
  cp_pullUp_hint: '按住往上的按鈕。',
  cp_waitForGreen: '✋ 還沒，等綠色。',
  cp_gearUp: '🛞 收起輪子！',
  cp_gearUp_hint: '點輪子按鈕。',
  cp_turnToTarget: '↗️ 轉向箭頭的方向。',
  cp_turnToTarget_hint: '往左或往右轉。',
  cp_flyToTarget: '📍 直直飛到地標。',
  cp_flyToTarget_hint: '讓箭頭朝上。',
  cp_flyby: '👀 低低飛過地標！',
  cp_flyby_hint: '再飛低些。',
  cp_headHome: '🏠 現在飛回家。',
  cp_headHome_hint: '跟著箭頭找跑道。',
  cp_slowDown: '⬇️ 把油門往下拉。',
  cp_slowDown_hint: '慢到綠色就好。',
  cp_gearDown: '🛞 放下輪子！',
  cp_gearDown_hint: '再點輪子按鈕。',
  cp_flaps: '🪽 放下襟翼！',
  cp_flaps_hint: '點襟翼按鈕。',
  cp_lineUp: '🛣️ 對準跑道。',
  cp_lineUp_hint: '轉到跑道在前面。',
  cp_descend: '🔽 慢慢往下降。',
  cp_descend_hint: '跟著下降指示走。',
  cp_touchdown: '🛬 輕輕落地。',
  cp_touchdown_hint: '機頭抬高些。',
  cp_stop: '🛑 油門拉下，停下來。',
  cp_stop_hint: '油門拉到最下面。',

  lm_taipei101_name: '台北101',
  lm_taipei101_fact: '台北101有101層樓。',
  lm_eiffel_name: '艾菲爾鐵塔',
  lm_eiffel_fact: '艾菲爾鐵塔在巴黎。',
  lm_pyramids_name: '金字塔',
  lm_pyramids_fact: '金字塔非常古老。',
  lm_liberty_name: '自由女神像',
  lm_liberty_fact: '她高高舉著火炬。',
  lm_fuji_name: '富士山',
  lm_fuji_fact: '富士山是日本最高的山。',
  lm_greatwall_name: '萬里長城',
  lm_greatwall_fact: '長城非常非常長。',
  lm_sydney_name: '雪梨歌劇院',
  lm_sydney_fact: '屋頂像船帆。',
  lm_bigben_name: '大笨鐘',
  lm_bigben_fact: '大笨鐘是個大時鐘。',

  sun_button: '換時間',

  nav_passport: '🛂 護照',
  passport_title: '🛂 我的護照',
  passport_empty: '✈️ 飛到地標，就能蓋章！',
  passport_slot_empty: '還沒去過',

  webgl_unavailable: '😢 這個裝置沒辦法顯示 3D 天空。',

  ctl_throttle: '油門',
  ctl_up: '上',
  ctl_down: '下',
  ctl_left: '左',
  ctl_right: '右',
  ctl_flaps: '襟翼',
  ctl_gear: '輪子',
  ctl_rudder_left: '舵向左',
  ctl_rudder_right: '舵向右',
};
