import React, { createContext, useContext, useState, useEffect } from "react";
import { themes } from "../themes/themes";
import ModalSettings from "../components/ModalSettings/ModalSettings.jsx";
import Snowfall from "../components/Snowfall/Snowfall.jsx";

const ThemeContext = createContext();

export const ThemeProvider = ({ children }) => {
    // по умолчанию фиолетовая тема
    const [themeKey, setThemeKey] = useState("midnightTheme");

    // при первом запуске читаем сохранённую тему
    useEffect(() => {
        const savedTheme = localStorage.getItem("theme");
        if (savedTheme && themes[savedTheme]) {
            setThemeKey(savedTheme);
        }
    }, []);

    // при смене темы сохраняем её в localStorage
    useEffect(() => {
        localStorage.setItem("theme", themeKey);
        const theme = themes[themeKey];
        if (theme?.gradient) {
            // прокидываем градиент в CSS-переменную
            document.documentElement.style.setProperty("--app-gradient", theme.gradient);
            document.documentElement.style.setProperty("--app-fontColor", theme.fontColor);
            document.documentElement.style.setProperty("--app-headerGradient", theme.headerGradient);
        }
    }, [themeKey]);

    const changeTheme = (newKey) => {
        if (themes[newKey]) {
            setThemeKey(newKey);
        }
    };

    // settings modal state available globally via theme context
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    // снег выключен, пока пользователь сам его не включит
    const [snowEnabled, setSnowEnabled] = useState(() => localStorage.getItem("snowEnabled") === "1");

    useEffect(() => {
        localStorage.setItem("snowEnabled", snowEnabled ? "1" : "0");
    }, [snowEnabled]);
    const openSettings = () => setIsSettingsOpen(true);
    const closeSettings = () => setIsSettingsOpen(false);

    const theme = themes[themeKey];

    return (
        <ThemeContext.Provider 
            value={{ 
                theme, 
                changeTheme, 
                themeKey, 
                openSettings,
                closeSettings, 
                isSettingsOpen,
                snowEnabled,
                setSnowEnabled,
            }}
        >
            {children}
            <Snowfall />
            <ModalSettings isOpen={isSettingsOpen} onClose={closeSettings} />
        </ThemeContext.Provider>
    );
};

export const useTheme = () => useContext(ThemeContext);
