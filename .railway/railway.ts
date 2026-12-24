// Railway Infrastructure as Code (https://docs.railway.com/infrastructure-as-code). See docs/DEPLOY.md.
import { defineRailway, github, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const data = volume("data");

  const app = service("account-balance-analyzer", {
    // Your fork, if you deploy your own copy.
    source: github("Softjey/account-balance-analyzer", { branch: "main" }),
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    // SQLite files on one disk: never more than one copy of the app.
    replicas: 1,
    deploy: {
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 10,
      requiredMountPath: "/data",
      // After SIGTERM, running answers get this long to finish.
      drainingSeconds: 60,
      overlapSeconds: 0,
    },
    volumeMounts: { "/data": { ...data, backupSchedules: ["DAILY", "WEEKLY"] } },
  });

  return project("account-balance-analyzer", {
    // Variables hold secrets and stay in Railway: this file never reads or changes them.
    variables: { managed: false },
    resources: [app, data],
  });
});
