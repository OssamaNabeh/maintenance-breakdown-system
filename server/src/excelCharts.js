import JSZip from 'jszip';

function escXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function chartTitleXml(title) {
  return `<c:title>
    <c:tx>
      <c:rich>
        <a:bodyPr/>
        <a:lstStyle/>
        <a:p>
          <a:pPr><a:defRPr sz="1200" b="1"><a:solidFill><a:srgbClr val="111318"/></a:solidFill></a:defRPr></a:pPr>
          <a:r><a:rPr lang="en-US" sz="1200" b="1"/><a:t>${escXml(title)}</a:t></a:r>
        </a:p>
      </c:rich>
    </c:tx>
    <c:overlay val="0"/>
  </c:title>`;
}

function axesXml(catId = 100, valId = 200) {
  return `<c:catAx>
    <c:axId val="${catId}"/>
    <c:scaling><c:orientation val="minMax"/></c:scaling>
    <c:delete val="0"/>
    <c:axPos val="b"/>
    <c:numFmt formatCode="General" sourceLinked="1"/>
    <c:majorTickMark val="none"/>
    <c:minorTickMark val="none"/>
    <c:tickLblPos val="nextTo"/>
    <c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="D5D9E0"/></a:solidFill></a:ln></c:spPr>
    <c:crossAx val="${valId}"/>
    <c:crosses val="autoZero"/>
    <c:auto val="1"/>
    <c:lblAlgn val="ctr"/>
    <c:lblOffset val="100"/>
  </c:catAx>
  <c:valAx>
    <c:axId val="${valId}"/>
    <c:scaling><c:orientation val="minMax"/></c:scaling>
    <c:delete val="0"/>
    <c:axPos val="l"/>
    <c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E8EAEE"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>
    <c:numFmt formatCode="#,##0" sourceLinked="0"/>
    <c:majorTickMark val="none"/>
    <c:minorTickMark val="none"/>
    <c:tickLblPos val="nextTo"/>
    <c:spPr><a:ln><a:noFill/></a:ln></c:spPr>
    <c:crossAx val="${catId}"/>
    <c:crosses val="autoZero"/>
    <c:crossBetween val="between"/>
  </c:valAx>`;
}

function wrapChartSpace(title, plotAreaInner) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
              xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
              xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:roundedCorners val="0"/>
  <c:chart>
    ${chartTitleXml(title)}
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      ${plotAreaInner}
      ${axesXml(100, 200)}
    </c:plotArea>
    <c:legend>
      <c:legendPos val="b"/>
      <c:overlay val="0"/>
    </c:legend>
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
  </c:chart>
  <c:spPr>
    <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
    <a:ln w="9525"><a:solidFill><a:srgbClr val="E8EAEE"/></a:solidFill></a:ln>
  </c:spPr>
</c:chartSpace>`;
}

export function buildComboBarLineChartXml({ title, catRef, barName, barRef, barColor, lineName, lineRef, lineColor }) {
  const plotArea = `
    <c:barChart>
      <c:barDir val="col"/>
      <c:grouping val="clustered"/>
      <c:varyColors val="0"/>
      <c:ser>
        <c:idx val="0"/><c:order val="0"/>
        <c:tx><c:v>${escXml(barName)}</c:v></c:tx>
        <c:spPr><a:solidFill><a:srgbClr val="${barColor}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>
        <c:invertIfNegative val="0"/>
        <c:cat><c:strRef><c:f>${escXml(catRef)}</c:f></c:strRef></c:cat>
        <c:val><c:numRef><c:f>${escXml(barRef)}</c:f></c:numRef></c:val>
      </c:ser>
      <c:gapWidth val="80"/>
      <c:axId val="100"/><c:axId val="200"/>
    </c:barChart>
    <c:lineChart>
      <c:grouping val="standard"/>
      <c:varyColors val="0"/>
      <c:ser>
        <c:idx val="1"/><c:order val="1"/>
        <c:tx><c:v>${escXml(lineName)}</c:v></c:tx>
        <c:spPr>
          <a:ln w="25400"><a:solidFill><a:srgbClr val="${lineColor}"/></a:solidFill><a:prstDash val="dash"/></a:ln>
        </c:spPr>
        <c:marker><c:symbol val="none"/></c:marker>
        <c:cat><c:strRef><c:f>${escXml(catRef)}</c:f></c:strRef></c:cat>
        <c:val><c:numRef><c:f>${escXml(lineRef)}</c:f></c:numRef></c:val>
        <c:smooth val="0"/>
      </c:ser>
      <c:axId val="100"/><c:axId val="200"/>
    </c:lineChart>`;
  return wrapChartSpace(title, plotArea);
}

export function buildBarChartXml({ title, catRef, series, stacked = false }) {
  const grouping = stacked ? 'stacked' : 'clustered';
  const overlap = stacked ? '<c:overlap val="100"/>' : '';
  const serXml = series
    .map(
      (s, idx) => `
      <c:ser>
        <c:idx val="${idx}"/><c:order val="${idx}"/>
        <c:tx><c:v>${escXml(s.name)}</c:v></c:tx>
        <c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>
        <c:invertIfNegative val="0"/>
        <c:cat><c:strRef><c:f>${escXml(catRef)}</c:f></c:strRef></c:cat>
        <c:val><c:numRef><c:f>${escXml(s.ref)}</c:f></c:numRef></c:val>
      </c:ser>`
    )
    .join('');

  const plotArea = `
    <c:barChart>
      <c:barDir val="col"/>
      <c:grouping val="${grouping}"/>
      <c:varyColors val="0"/>
      ${serXml}
      <c:gapWidth val="80"/>
      ${overlap}
      <c:axId val="100"/><c:axId val="200"/>
    </c:barChart>`;
  return wrapChartSpace(title, plotArea);
}

/**
 * Injects native OpenXML charts onto a target worksheet (1-based sheetNumber) inside an existing .xlsx Buffer.
 * Each chart entry: { xml: string, fromCol, fromRow, toCol, toRow } (0-based anchor coordinates).
 */
export async function injectChartsIntoXlsx(xlsxBuffer, sheetNumber, charts) {
  if (!charts || charts.length === 0) return xlsxBuffer;

  const zip = await JSZip.loadAsync(xlsxBuffer);
  const sheetPath = `xl/worksheets/sheet${sheetNumber}.xml`;
  const sheetRelsPath = `xl/worksheets/_rels/sheet${sheetNumber}.xml.rels`;
  const drawingPath = 'xl/drawings/drawing1.xml';
  const drawingRelsPath = 'xl/drawings/_rels/drawing1.xml.rels';

  // 1. Add chart XML files
  const drawingRelEntries = [];
  const anchorEntries = [];
  const contentTypeOverrides = [
    `<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`,
  ];

  charts.forEach((ch, idx) => {
    const n = idx + 1;
    const rId = `rId${n}`;
    zip.file(`xl/charts/chart${n}.xml`, ch.xml);
    contentTypeOverrides.push(
      `<Override PartName="/xl/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`
    );
    drawingRelEntries.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${n}.xml"/>`
    );
    anchorEntries.push(`
      <xdr:twoCellAnchor>
        <xdr:from><xdr:col>${ch.fromCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.fromRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
        <xdr:to><xdr:col>${ch.toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
        <xdr:graphicFrame macro="">
          <xdr:nvGraphicFramePr>
            <xdr:cNvPr id="${n + 1}" name="Chart ${n}"/>
            <xdr:cNvGraphicFramePr/>
          </xdr:nvGraphicFramePr>
          <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
          <a:graphic>
            <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
              <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
                       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                       r:id="${rId}"/>
            </a:graphicData>
          </a:graphic>
        </xdr:graphicFrame>
        <xdr:clientData/>
      </xdr:twoCellAnchor>`);
  });

  // 2. Write drawing1.xml and its rels
  const drawingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  ${anchorEntries.join('\n')}
</xdr:wsDr>`;

  const drawingRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${drawingRelEntries.join('\n  ')}
</Relationships>`;

  zip.file(drawingPath, drawingXml);
  zip.file(drawingRelsPath, drawingRelsXml);

  // 3. Attach <drawing r:id="rId1"/> to target worksheet + worksheet rels
  let sheetXml = await zip.file(sheetPath).async('string');
  if (!sheetXml.includes('xmlns:r=')) {
    sheetXml = sheetXml.replace(
      '<worksheet ',
      '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    );
  }
  sheetXml = sheetXml.replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>');
  zip.file(sheetPath, sheetXml);

  const sheetRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`;
  zip.file(sheetRelsPath, sheetRelsXml);

  // 4. Register Content Types
  let ctXml = await zip.file('[Content_Types].xml').async('string');
  ctXml = ctXml.replace('</Types>', `${contentTypeOverrides.join('\n')}</Types>`);
  zip.file('[Content_Types].xml', ctXml);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
