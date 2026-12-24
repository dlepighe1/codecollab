const light = {
    cardBg: 'bg-[#eef5fc]',
    cardBorder: 'border-[#d9e4f1] hover:border-[#a9bdd7]',
    heading: 'text-[#14213b]',
    subtext: 'text-[#52617d]',
    highlight: 'text-[#155de0]',
    badgeBg: 'bg-[#e8f1ff]',
    badgeBorder: 'border-[#d9e4f1]',
    iconContainer: 'bg-[#e8f1ff]',
    modalBg: 'bg-[#f8fbff]',
    inputBg: 'bg-white',
    inputBorder: 'border-[#bdcce0] focus:border-[#1763ee]',
    inputText: 'text-[#14213b]',
    hoverGradient: 'from-[#1763ee] to-[#1763ee]',
    buttonPrimary: 'bg-[#1763ee] hover:bg-[#0f55d5] text-white',
    statIconColor: 'text-[#52617d]',
};

const dark: typeof light = {
    cardBg: 'bg-[#1c2940]',
    cardBorder: 'border-[#34435d] hover:border-[#596a88]',
    heading: 'text-[#f3f6ff]',
    subtext: 'text-[#aab6cc]',
    highlight: 'text-[#8aa2ff]',
    badgeBg: 'bg-[#202f49]',
    badgeBorder: 'border-[#34435d]',
    iconContainer: 'bg-[#202f49]',
    modalBg: 'bg-[#142137]',
    inputBg: 'bg-[#0f1a2d]',
    inputBorder: 'border-[#3b4a63] focus:border-[#8b8df5]',
    inputText: 'text-[#f3f6ff]',
    hoverGradient: 'from-[#6c8cff] to-[#6c8cff]',
    buttonPrimary: 'bg-[#6c8cff] hover:bg-[#7e99ff] text-[#0b1424]',
    statIconColor: 'text-[#aab6cc]',
};

export const THEME_STYLES = { Light: light, Dark: dark };
