import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ShieldOff, Home, ArrowLeft } from "lucide-react";
import styles from "./Unauthorized.module.css";

const Unauthorized = () => {
    const navigate = useNavigate();
    const { t } = useTranslation();

    return (
        <div className={styles.page}>
            <div className={`${styles.blob} ${styles.blobA}`} aria-hidden />
            <div className={`${styles.blob} ${styles.blobB}`} aria-hidden />

            <div className={styles.card}>
                <div className={styles.iconWrap} aria-hidden>
                    <ShieldOff size={64} strokeWidth={2} />
                </div>

                <span className={styles.code}>{t("unauthorized.code")}</span>
                <h1 className={styles.title}>{t("unauthorized.title")}</h1>
                <p className={styles.description}>
                    {t("unauthorized.description")}
                </p>

                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => navigate("/orderPanel")}
                    >
                        <Home size={16} strokeWidth={2} />
                        {t("unauthorized.home")}
                    </button>
                    <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={() => navigate(-1)}
                    >
                        <ArrowLeft size={16} strokeWidth={2} />
                        {t("unauthorized.back")}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Unauthorized;
