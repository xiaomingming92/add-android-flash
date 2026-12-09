// 策略：选通道、选方案。纯选择，不执行、不持状态。
import { plan, step } from "./model.mjs";

export class UnsupportedPlan extends Error {}

/** 活动槽走 fastbootd（官方通道）；对槽只能 root + dd。 */
export const chooseChannel = (active, target) => (active === target ? "fastbootd" : "root-dd");

export const planInitBoot = (image, target) =>
  plan("init-boot", target, [step("write", `init_boot_${target}`, image, "KSU root（只影响能否 root）")]);

export const planLkPlusInitBoot = (lk, initBoot, target) =>
  plan("lk+init-boot", target, [
    step("write", `lk_${target}`, lk, "搬根：把补丁 LK 写进目标槽"),
    step("write", `init_boot_${target}`, initBoot, "预置 root"),
    step("recheck"),
  ]);

/** 跨 OS 大版本才需要：修补目标槽 vendor_boot 以兼容旧 LK + 去 vivo 反 root。 */
export const planVendorBoot = () => {
  throw new UnsupportedPlan("跨大版本需要修补 vendor_boot（兼容旧 LK + 移除 vivo 反 root），本工具未实现");
};
