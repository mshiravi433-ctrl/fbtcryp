// Lazy shared Lab workspace: existing components, not duplicate simulators.
import PredictionCard from './Lab/PredictionCard.jsx';
import PaperTrade from './Lab/PaperTrade.jsx';
import InvestmentSim from './Lab/InvestmentSim.jsx';
import AppGuide from './Lab/AppGuide.jsx';
import Challenges from './Lab/Challenges.jsx';
import Lesson from './Lab/Lesson.jsx';
import RiskTrainer from './Lab/RiskTrainer.jsx';
import Glossary from './Lab/Glossary.jsx';
import StrategyLab from './Lab/StrategyLab.jsx';
import DeFiSim from './Lab/DeFiSim.jsx';
import WhatIf from './Lab/WhatIf.jsx';
import ComparePortfolios from './Lab/ComparePortfolios.jsx';
import LevelSystem from './Lab/LevelSystem.jsx';
import Leaderboard from './Lab/Leaderboard.jsx';
export const labTools = {
  predict: PredictionCard,
  paper: PaperTrade,
  invest: InvestmentSim,
  guide: AppGuide,
  challenges: Challenges,
  lessons: Lesson,
  risk: RiskTrainer,
  glossary: Glossary,
  strategy: StrategyLab,
  defi: DeFiSim,
  whatif: WhatIf,
  compare: ComparePortfolios,
  level: LevelSystem,
  leaderboard: Leaderboard
};
