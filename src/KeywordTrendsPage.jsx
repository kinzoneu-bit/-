import React, { useEffect, useRef } from "react";
import { supabase } from "./lib/supabase";
import { mountTrends } from "./keywordTrends";

export default function KeywordTrendsPage({ userId }) {
  const host = useRef(null);
  useEffect(() => {
    if (!userId) return;
    return mountTrends(host.current, async args => {
      const { data, error } = await supabase.rpc("kinzon_aba_v1", { args });
      if (error?.code === "PGRST202") {
        throw new Error("关键词趋势接口尚未就绪，请联系管理员检查数据库部署。");
      }
      if (error) throw new Error(error.message);
      return data;
    });
  }, [userId]);
  return <div ref={host} />;
}
