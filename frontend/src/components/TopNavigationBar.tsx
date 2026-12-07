import React from 'react';
import { ChevronDown, Search, Settings } from 'lucide-react';
import { UserClass } from '../types';

interface TopNavigationBarProps {
  activeClass: UserClass | null;
  onClassSwitcherClick: () => void;
  onSearchClick: () => void;
  onSettingsClick: () => void;
}

export const TopNavigationBar: React.FC<TopNavigationBarProps> = ({
  activeClass,
  onClassSwitcherClick,
  onSearchClick,
  onSettingsClick,
}) => {
  return (
    <header className="study-phone-header">
      <div className="flex items-center justify-between px-4 h-14">
        {/* Class Switcher */}
        <button
          onClick={onClassSwitcherClick}
          className="min-w-0 flex items-center space-x-2 px-3 py-2 rounded-lg hover:bg-white/10 active:bg-white/20 transition-colors"
        >
          <span className="text-white font-medium text-base truncate">
            {activeClass?.name || 'Select Class'}
          </span>
          <ChevronDown className="w-5 h-5 text-white/70" />
        </button>

        {/* Right Actions */}
        <div className="flex shrink-0 items-center">
          {/* Search Button */}
          <button
            aria-label="Search workspace" onClick={onSearchClick}
            className="w-11 h-11 rounded-full flex items-center justify-center hover:bg-white/10 active:bg-white/20 transition-colors"
          >
            <Search className="w-5 h-5 text-white/80" />
          </button>

          {/* Settings Button */}
          <button
            aria-label="Settings" onClick={onSettingsClick}
            className="w-11 h-11 rounded-full flex items-center justify-center hover:bg-white/10 active:bg-white/20 transition-colors"
          >
            <Settings className="w-5 h-5 text-white/80" />
          </button>
        </div>
      </div>
    </header>
  );
};
