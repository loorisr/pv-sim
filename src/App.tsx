/** Wires the state hooks (src/app) to the screens (src/ui). */
import { useState } from 'react';
import type { Project } from './types';
import { MOUNTING_UC } from './types';
import { defaultProject } from './defaults';
import { isMicroinverter, microinverterLayout } from './equipment/catalog';
import { standardOffsetHours } from './weather/timeconv';
import { SCREENS } from './app/screens';
import type { Screen, StepStatus } from './app/screens';
import { useDesign } from './app/useDesign';
import { useOrientation } from './app/useOrientation';
import { useProjects } from './app/useProjects';
import { useSelfUse } from './app/useSelfUse';
import { useSimulation } from './app/useSimulation';
import { useSizing } from './app/useSizing';
import { useWeather } from './app/useWeather';
import { Header } from './ui/Header';
import { SiteScreen } from './ui/Site/SiteScreen';
import { ArrayScreen } from './ui/Array/ArrayScreen';
import { EquipmentScreen } from './ui/Equipment/EquipmentScreen';
import { SelfUseScreen } from './ui/SelfUse/SelfUseScreen';
import { SizingScreen } from './ui/Sizing/SizingScreen';
import { ResultsScreen } from './ui/Results/ResultsScreen';

export default function App() {
  const [project, setProject] = useState<Project>(() => defaultProject());
  const [screen, setScreen] = useState<Screen>('site');
  const [projectMessage, setProjectMessage] = useState<string | null>(null);
  const patchProject = (patch: Partial<Project>) => setProject((p) => ({ ...p, ...patch }));

  const wx = useWeather({ project, patchProject, setProjectMessage });
  const design = useDesign(project, wx);
  const sizing = useSizing(project, wx, design);
  const sim = useSimulation(project, wx, design, sizing);
  const selfUse = useSelfUse(project, wx, sim);
  const orientation = useOrientation(project, patchProject, design, selfUse);
  const projects = useProjects({
    project,
    setProject,
    weatherHook: wx,
    setProjectMessage,
    onNew: () => {
      sim.reset();
      sizing.reset();
      orientation.reset();
      setScreen('site');
    },
  });

  const screenIndex = SCREENS.findIndex((s) => s.id === screen);
  const goTo = (id: Screen) => {
    setScreen(id);
    window.scrollTo({ top: 0 });
  };

  const status: Record<Screen, StepStatus> = {
    site: wx.siteMismatch || wx.weatherError ? 'bad' : wx.weather ? 'done' : 'todo',
    array: 'todo',
    equipment: design.fit.error ? 'bad' : 'todo',
    sizing: design.manualChecks.some((c) => !c.pass && c.severity === 'blocking') ? 'bad' : 'todo',
    results: sim.runs.length > 0 ? (sim.stale ? 'bad' : 'done') : 'todo',
    selfuse: selfUse.result && !sim.stale ? 'done' : 'todo',
  };

  return (
    <div className="app">
      <Header
        projectName={project.name}
        onProjectName={(name) => patchProject({ name })}
        projects={projects}
        screen={screen}
        status={status}
        goTo={goTo}
        projectMessage={projectMessage}
        onDismiss={() => setProjectMessage(null)}
      />

      <main>
        {screen === 'site' && (
          <SiteScreen
            site={project.site}
            onSite={(site) => patchProject({ site })}
            apiKey={wx.apiKeyInput}
            onApiKey={wx.handleApiKey}
            rememberKey={wx.rememberKey}
            onRememberKey={wx.handleRememberKey}
            onTestKey={() => void wx.handleTestKey()}
            keyTestMessage={wx.keyTestMessage}
            onFetchWeather={(force) => void wx.handleFetchWeather(force)}
            onPvgisFile={(f) => void wx.handlePvgisFile(f)}
            onSaveTmy={wx.handleSaveTmyFile}
            onLoadTmyFile={(f) => void wx.handleLoadTmyFile(f)}
            onUseDemo={wx.handleDemo}
            weatherBusy={wx.weatherBusy}
            weatherProgress={wx.weatherProgress}
            weatherError={wx.weatherError}
            siteMismatch={wx.siteMismatch}
            tmyMethod={wx.tmyMethod}
            tmyWeights={project.tmyWeights}
            onTmyMethod={(m, w) => void wx.handleTmyMethod(m, w)}
            progress={wx.downloadFraction}
            onCancelDownload={wx.cancelDownload}
            weather={wx.weather ? { ...wx.weather, tmyHoursCount: wx.weather.tmy.length } : null}
            horizon={project.array.horizon}
            onHorizon={(horizon) => patchProject({ array: { ...project.array, horizon } })}
            onGeocode={(q) => void wx.handleGeocode(q)}
            geoResults={wx.geoResults}
          />
        )}
        {screen === 'array' && (
          <ArrayScreen
            array={project.array}
            onChange={(array) => patchProject({ array })}
            error={null}
            orientation={orientation}
            canOptimise={!!wx.weather && !wx.siteMismatch && !!design.fit.fit}
            currency={project.selfUse.economics.currency}
          />
        )}
        {screen === 'equipment' && (
          <EquipmentScreen
            module={project.module}
            onModule={(module) => patchProject({ module })}
            inverter={project.inverter}
            onInverter={(inverter) => patchProject({ inverter })}
            onPickInverter={(inverter) => {
              if (!isMicroinverter(inverter)) return patchProject({ inverter });
              const { layout, extraPlanes } = microinverterLayout(inverter, project.layout, project.array.extraPlanes ?? []);
              patchProject({ inverter, layout, array: { ...project.array, extraPlanes } });
            }}
            fit={design.fit.fit}
            fitError={design.fit.error}
          />
        )}
        {screen === 'sizing' && (
          <SizingScreen
            extraPlanes={project.array.extraPlanes ?? []}
            onExtraPlanes={(extraPlanes) => patchProject({ array: { ...project.array, extraPlanes } })}
            mpptCount={project.inverter.mpptCount}
            layout={project.layout}
            onLayout={(layout) => patchProject({ layout })}
            manualChecks={design.manualChecks}
            designInfo={design.design.info}
            iscSafetyFactor={project.iscSafetyFactor}
            onIscSafetyFactor={(v) => patchProject({ iscSafetyFactor: v })}
            overloadThresholdPct={project.overloadLossThresholdPct}
            onOverloadThresholdPct={(v) => patchProject({ overloadLossThresholdPct: v })}
            targetKind={sizing.targetKind}
            onTargetKind={sizing.setTargetKind}
            targetValue={sizing.targetValue}
            onTargetValue={sizing.setTargetValue}
            onSearch={() => void sizing.handleSearch()}
            searching={sizing.searching}
            searchMessage={sizing.searchMessage}
            candidates={sizing.sortedCandidates}
            sortBy={sizing.sortBy}
            onSortBy={sizing.setSortBy}
            compareKeys={sizing.compareKeys}
            onToggleCompare={sizing.toggleCompare}
            error={sizing.sizingError}
            hasTmy={!!wx.weather}
            hasFit={!!design.fit.fit}
          />
        )}
        {screen === 'results' && (
          <ResultsScreen
            project={project}
            runs={sim.runs}
            onRun={() => void sim.handleRunResults()}
            running={sim.running}
            error={sim.resultsError}
            weatherOrigin={wx.weather?.origin ?? null}
            weatherWarnings={[...(wx.weather?.warnings ?? []), ...(wx.weather?.quality?.warnings ?? [])]}
            hasTmy={!!wx.weather && !wx.siteMismatch}
            hasFit={!!design.fit.fit}
            fitSummary={design.fitSummary}
            yearly={sim.yearly}
            selfUse={selfUse}
            stale={sim.stale}
          />
        )}
        {screen === 'selfuse' && (
          <SelfUseScreen
            value={project.selfUse}
            onChange={(v) => patchProject({ selfUse: v })}
            selfUse={selfUse}
            hasTmy={!!wx.weather && !wx.siteMismatch && !!design.fit.fit}
            running={sim.running}
            stale={sim.stale}
            error={sim.resultsError}
            onRun={() => void sim.handleRunResults()}
          />
        )}
        <div className="pager no-print">
          {screenIndex > 0 ? <button type="button" onClick={() => goTo(SCREENS[screenIndex - 1]!.id)}>← {SCREENS[screenIndex - 1]!.label}</button> : <span />}
          {screenIndex < SCREENS.length - 1 ? <button type="button" className="primary" onClick={() => goTo(SCREENS[screenIndex + 1]!.id)}>{SCREENS[screenIndex + 1]!.label} →</button> : null}
        </div>
      </main>

      <footer className="no-print">
        <p>
          Pre-design estimates only — not bankable. Weather: Open-Meteo / ERA5 (Copernicus), CC BY 4.0, modified in your browser
          (TMY generation); PVGIS uploads remain under PVGIS terms. Code: PolyForm Noncommercial 1.0.0 — non-commercial use only;
          a paid weather key does not permit commercial use of this app. Everything runs locally; projects and weather cache stay
          in this browser's IndexedDB.
        </p>
        <p className="hint">Local standard time offset for {project.site.lonDeg.toFixed(1)}°E/W: {standardOffsetHours(project.site.lonDeg)} h from UTC. Mounting Uc defaults: free-standing {MOUNTING_UC.freestanding}, partly ventilated {MOUNTING_UC.partlyVentilated}, insulated back {MOUNTING_UC.insulatedBack} W/m²K.</p>
      </footer>
    </div>
  );
}
